# `make` runs the checks. `make book` rebuilds book.json from a Lichess dump.
# `make maia` exports the network that predicts people's moves again.
DUMP ?= https://database.lichess.org/standard/lichess_db_standard_rated_2026-11.pgn.zst
BYTES ?= 1048576000
SOURCE ?= Lichess, November 2026, players rated 1600+
MIN_SHARE ?= 0.01
MIN_GAMES ?= 100
NODES ?= 300000
WORK ?= build/work

test: test-game test-tree

test-game: apps/node_modules server/node_modules
	cd apps && npx playwright install chromium-headless-shell
	npm test --silent

test-tree:
	cd build/tree && cargo test --release --quiet

book: $(WORK)/evals.done
	node build/assemble.mjs $(WORK)/tree.jsonl $(WORK)/evals.jsonl build/eco "$(SOURCE)" > $(WORK)/book.json
	mv $(WORK)/book.json book.json

$(WORK)/evals.done: $(WORK)/tree.jsonl
	node build/grade.mjs $< $(WORK)/evals.jsonl $(NODES)
	touch $@

$(WORK)/tree.jsonl: $(WORK)/games.pgn.zst
	cd build/tree && cargo build --release --quiet
	zstd -dcq $< 2>/dev/null | build/tree/target/release/opening-tree $(MIN_SHARE) $(MIN_GAMES) > $@

$(WORK)/games.pgn.zst:
	mkdir -p $(WORK)
	curl -f --speed-limit 20000 --speed-time 30 -r 0-$$(($(BYTES) - 1)) $(DUMP) -o $@

maia:
	uv run build/maia.py vendor/maia/maia3-5m.onnx test/maia-reference.json

# `make web`, `make android` and `make ios` build what players get, in `dist` and in `apps`. The sounds of the
# official game are laid over the free ones, where they are. `make phone` puts the Android app on the phone.
SOUNDS ?= $(wildcard ../chess-dungeon-sounds)
export JAVA_HOME ?= /opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home
export ANDROID_HOME ?= /opt/homebrew/share/android-commandlinetools

web:
	node build/release.mjs dist/web $(SOUNDS)

apps/node_modules server/node_modules: %/node_modules: %/package-lock.json
	cd $* && npm ci --silent
	touch $@

apps: apps/node_modules
	node build/release.mjs apps/www $(SOUNDS)
	cd apps && npx cap sync

android: apps
	cd apps/android && ./gradlew -q :app:assembleDebug :app:lintDebug

phone: android
	apps/phone.sh apps/android/app/build/outputs/apk/debug/app-debug.apk org.nolamusic.lukepalmer.chessdungeon/.MainActivity

ios: apps
	xcodebuild -quiet -project apps/ios/App/App.xcodeproj -scheme App -destination 'generic/platform=iOS Simulator' -derivedDataPath apps/ios/DerivedData CODE_SIGNING_ALLOWED=NO build

# `make play` serves the game with its shop, where all sign-ins and payments are pretended, and LIMIT positions are free. `make server` releases the real one.
LIMIT ?= 20
play:
	node server/play.mjs $(LIMIT)

# `make play-phone` opens it on the phone instead, by an invitation.
play-phone:
	node server/play.mjs $(LIMIT) --phone

server: server/node_modules
	cd server && npx wrangler d1 migrations apply chess-dungeon --remote && npx wrangler deploy

# `make invite FOR=Ann` makes a link that gives a friend the full game.
invite:
	@node server/invite.mjs "$(FOR)"

screenshots: web apps/node_modules
	node apps/screenshots.mjs dist/screenshots

icons:
	uv run build/icons.py

.PHONY: play play-phone server invite test test-game test-tree book maia web apps android phone ios icons screenshots
