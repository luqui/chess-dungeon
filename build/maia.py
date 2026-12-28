# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#   "maia3 @ git+https://github.com/CSSLab/maia3@1e13597c42d4858b7cfd7cfdae01e297263364b2",
#   "torch==2.16.0", "numpy==2.5.5", "onnx==1.24.0", "onnxruntime==1.32.0",
# ]
# ///
"""Exports the move predictions of Maia-3 5M, and records some for test/maia.test.js:
uv run build/maia.py MODEL.onnx REFERENCE.json

Weights are stored in 8 bits, and are floats again once loaded."""
import json
import math
import sys
import warnings
from collections import deque

import chess
import numpy as np
import onnx
import onnxruntime
import torch
from maia3.dataset import get_historical_tokens, get_legal_moves_mask, tokenize_board
from maia3.uci import load_model, parse_args
from maia3.utils import get_all_possible_moves, mirror_move
from huggingface_hub import hf_hub_download
from onnx import TensorProto, helper, numpy_helper

CHECKPOINT = dict(repo_id="UofTCSSLab/Maia3-5M", filename="maia3-5m.pt", revision="b6559de2398d7140b985f28fd2c19fb5e47ddabe")
HISTORY = 8
PLANES = 12 * HISTORY
SMALL = 256
RATINGS = [600, 1100, 1550, 2400]
LINES = {
    "start": "",
    "black to move": "e2e4",
    "castling both ways": "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 b1c3 d7d6 c1e3 c8e6 d1d2 d8d7",
    "black castles": "e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 b1c3 d7d6 c1e3 c8e6 d1d2 d8d7 e1g1",
    "en passant": "e2e4 a7a6 e4e5 d7d5",
    "repetition": "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6",
    "white promotes": "a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6",
    "black promotes": "h2h3 g7g5 h3h4 g5h4 g2g3 h4g3 a2a3 g3g2 a3a4",
    "in check": "e2e4 d7d5 f1b5",
    "long game": "d2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5 e1g1 b8c6 a2a3 b4c3 b2c3 d5c4 d3c4 d8c7 c4d3 e6e5 d1c2 f8e8 f3e5 c6e5 d4e5 c7e5",
}


class Rms(torch.nn.Module):
    def __init__(self, norm):
        super().__init__()
        self.weight = norm.weight
        self.eps = norm.eps or torch.finfo(torch.float32).eps

    def forward(self, x):
        return x * torch.rsqrt((x * x).mean(-1, keepdim=True) + self.eps) * self.weight


class Policy(torch.nn.Module):
    """The model without what it says of values and of time, in operations that can be exported."""

    def __init__(self, model):
        super().__init__()
        self.model = model
        for layer in model.transformer.layers:
            layer.norm1, layer.norm2 = Rms(layer.norm1), Rms(layer.norm2)

    def forward(self, tokens, own, other):
        m = self.model
        ratings = [m.interpolate_elo(r)[:, None].expand(-1, 64, -1) for r in (own, other)]
        x = m.transformer(m.token_projection(torch.cat([tokens, *ratings], -1)))
        origins, targets = m.proj_sq_from(x), m.proj_sq_to(x)
        scale = math.sqrt(m.cfg.head_hid_dim)
        moves = origins @ targets.transpose(1, 2) / scale
        promotions = moves[:, 48:56, 56:64, None] + (m.promo_bias_proj(targets[:, 56:64]) * scale)[:, None]
        return torch.cat([moves.flatten(1), promotions.flatten(1)], 1)


def store_in_8_bits(model):
    graph, unpack, scales = model.graph, [], []
    for tensor in graph.initializer:
        weights, name = numpy_helper.to_array(tensor), tensor.name
        if weights.dtype != np.float32 or weights.ndim != 2 or weights.size <= SMALL:
            continue
        ways = []
        for axis in (0, 1):
            scale = np.maximum(np.abs(weights).max(axis, keepdims=True) / 127, 1e-12).astype(np.float32)
            stored = np.round(weights / scale).astype(np.int8)
            ways.append((((stored * scale - weights) ** 2).sum(), axis, stored, scale))
        _, _, stored, scale = min(ways, key=lambda way: way[:2])
        tensor.CopyFrom(numpy_helper.from_array(stored, name + "_stored"))
        scales.append(numpy_helper.from_array(scale, name + "_scale"))
        unpack += [
            helper.make_node("Cast", [name + "_stored"], [name + "_float"], to=TensorProto.FLOAT),
            helper.make_node("Mul", [name + "_float", name + "_scale"], [name]),
        ]
    graph.initializer.extend(scales)
    nodes = unpack + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)


def main(model_path, reference_path):
    cfg = parse_args(["--model", "maia3-5m", "--checkpoint-path", hf_hub_download(**CHECKPOINT), "--device", "cpu"])
    official = load_model(cfg)
    example = (torch.zeros(1, 64, PLANES), torch.tensor([1500.0]), torch.tensor([1500.0]))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        torch.onnx.export(Policy(load_model(cfg)).eval(), example, model_path, opset_version=17, dynamo=False,
                          input_names=["tokens", "own", "other"], output_names=["policy"])
    model = onnx.load(model_path)
    store_in_8_bits(model)
    onnx.save(model, model_path)
    session = onnxruntime.InferenceSession(model_path, providers=["CPUExecutionProvider"])

    index = {uci: i for i, uci in enumerate(get_all_possible_moves())}
    reference, shifts = [], []
    for rating in RATINGS:
        for name, line in LINES.items():
            board = chess.Board()
            history = deque([tokenize_board(board)], maxlen=HISTORY)
            for uci in line.split():
                board.push_uci(uci)
                history.append(tokenize_board(board))
            tokens = get_historical_tokens(history, cfg, 0, 0, 0, 0)[None, :, :PLANES]
            elo = torch.tensor([float(rating)])
            illegal = ~get_legal_moves_mask(board, index)
            chances = lambda logits: torch.softmax(logits.masked_fill(illegal, -math.inf), -1)
            with torch.no_grad():
                expected = chances(official(tokens, elo, elo)[0][0])
            exported = chances(torch.tensor(session.run(None, dict(tokens=tokens.numpy(), own=elo.numpy(), other=elo.numpy()))[0][0]))
            shifts.append(float((exported - expected).abs().sum() / 2))
            moves = [m.uci() for m in board.legal_moves]
            seen = lambda uci: uci if board.turn else mirror_move(uci)
            reference.append(dict(name=name, rating=rating, moves=line.split(), policy={m: round(float(exported[index[seen(m)]]), 5) for m in moves}))
    print(f"8 bits move {100 * np.mean(shifts):.2f}% of the probability on average, and {100 * max(shifts):.2f}% at most")
    assert np.mean(shifts) < 0.01 and max(shifts) < 0.05
    with open(reference_path, "w") as f:
        f.write("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in reference) + "\n]\n")


main(*sys.argv[1:])
