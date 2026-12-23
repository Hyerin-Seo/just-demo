/**
 * Draw an HTML page of the source reader into a canvas, so it can be cropped and shown as a thumbnail the
 * way a real PDF page can. Styles are copied inline because the drawn copy cannot see the app's stylesheet.
 */
export async function renderPageToCanvas(page: HTMLElement, scale: number, opts?: { plain?: boolean }): Promise<HTMLCanvasElement> {
  const { offsetWidth: w, offsetHeight: h } = page;
  const copy = page.cloneNode(true) as HTMLElement;
  const from = [page, ...page.querySelectorAll<HTMLElement>("*")];
  const to = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  from.forEach((el, i) => {
    const style = getComputedStyle(el);
    let css = "";
    for (const name of style) css += `${name}:${style.getPropertyValue(name)};`;
    to[i].setAttribute("style", css);
    to[i].style.animation = "none";
    to[i].style.transition = "none";
    if (opts?.plain && el.matches(".jn-paper-highlight, .jn-paper-figure")) to[i].style.background = "none";
  });
  copy.style.margin = "0";
  copy.style.filter = "none"; // the "dark background" view is not part of the page

  const xml = new XMLSerializer().serializeToString(copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Words of an HTML page whose centre lies inside a rectangle (client coordinates). */
export function wordsInRect(page: HTMLElement, x1: number, y1: number, x2: number, y2: number): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const m of (node.textContent ?? "").matchAll(/\S+/g)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      if (cx >= x1 && cx <= x2 && cy >= y1 && cy <= y2) words.push(m[0]);
    }
  }
  return words.join(" ");
}
