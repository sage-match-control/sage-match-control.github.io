// Redrawing a panel in place: morph(el, html) makes el's content match html while keeping every node that is already
// there and still wanted. A refresh (a push or a poll) used to replace a whole panel with innerHTML, which throws its
// nodes away: the browser then loses the node it holds the scroll position against (CSS scroll anchoring), images are
// drawn afresh, and the page can jump or flicker though almost nothing changed. With morph, an unchanged refresh
// touches nothing, and a changed one touches only the text, attributes and nodes that differ.
//
//   morph(el, html)   returns whether anything was written (false when the panel already showed html)
//
// Nodes are matched by position and kind (the same tag, and the same id where one has an id). A <select> keeps the
// option the new markup marks selected. A focused <input> or <textarea> keeps what is being typed. Event listeners on
// nodes that stay are kept, so a panel must not bind a listener on its content after each redraw (they would add up);
// the views delegate from the panel itself.

let writes = 0;

/**
 * @param {Element} el    the panel
 * @param {string} html   its new content
 * @returns {boolean} whether anything was written
 */
export function morph(el, html) {
  if (!el) return false;
  // Not a document's element (a test's stand-in, or no DOM at all): write it whole, as before.
  if (typeof document === 'undefined' || !('firstChild' in el)) {
    if (el.innerHTML === html) return false;
    el.innerHTML = html;
    return true;
  }
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const before = writes;
  patchChildren(el, tpl.content);
  return writes !== before;
}

const sameKind = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName
  && (a.nodeType !== 1 || (a.id || '') === (b.id || ''));

function patchChildren(from, to) {
  const want = [...to.childNodes];
  let have = from.firstChild;
  for (const node of want) {
    if (!have) { from.appendChild(node); writes++; continue; }
    if (sameKind(have, node)) {
      patchNode(have, node);
      have = have.nextSibling;
    } else {
      const next = have.nextSibling;
      from.replaceChild(node, have);
      writes++;
      have = next;
    }
  }
  while (have) { const next = have.nextSibling; from.removeChild(have); writes++; have = next; }
}

function patchNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) { a.nodeValue = b.nodeValue; writes++; }
    return;
  }
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) { a.removeAttribute(name); writes++; }
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) { a.setAttribute(name, value); writes++; }
  const tag = a.nodeName;
  if ((tag === 'INPUT' || tag === 'TEXTAREA') && a === document.activeElement) return;
  if (tag === 'INPUT') {
    const value = b.getAttribute('value') ?? '';
    if (a.value !== value) a.value = value;
    if ('checked' in a) a.checked = b.hasAttribute('checked');
    return;
  }
  patchChildren(a, b);
  if (tag === 'SELECT') {
    const chosen = [...b.options].find(o => o.hasAttribute('selected'));
    if (chosen && a.value !== chosen.value) a.value = chosen.value;
  }
  if (tag === 'TEXTAREA' && a.value !== b.textContent) a.value = b.textContent;
}
