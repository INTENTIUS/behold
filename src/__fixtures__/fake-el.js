// A stand-in for the few DOM calls the panels make, for tests: this repo has no jsdom.
export class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.className = "";
    this.attrs = {};
    this.listeners = {};
    this._text = "";
  }
  get classList() {
    return { add: (...c) => (this.className = [...this.className.split(" ").filter(Boolean), ...c].join(" ")), contains: (c) => this.className.split(" ").includes(c) };
  }
  set textContent(t) {
    this._text = String(t);
    this.childNodes = [];
  }
  get textContent() {
    return this._text + this.childNodes.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  appendChild(c) {
    this.childNodes.push(c);
    return c;
  }
  append(...cs) {
    this.childNodes.push(...cs);
  }
  replaceChildren() {
    this.childNodes = [];
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  addEventListener(k, f) {
    this.listeners[k] = f;
  }
  /** Every element below this one, depth first. */
  all() {
    return this.childNodes.filter((c) => typeof c !== "string").flatMap((c) => [c, ...c.all()]);
  }
  find(cls) {
    return this.all().filter((e) => e.className.split(" ").includes(cls));
  }
}
