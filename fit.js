// How much smaller than usual a text may get, step by step.
const SCALES = [1, 0.92, 0.84, 0.76, 0.68, 0.62, 0.56, 0.5, 0.46]

// Sets the text of an element at the largest scale at which all of it shows. Its style takes the scale from `--fit`, and limits its height.
export function fitText(element, text = element.textContent) {
  element.textContent = text
  for (const scale of SCALES) {
    element.style.setProperty('--fit', scale)
    if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth) return
  }
}
