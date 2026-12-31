import { baseKeymap, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { Fragment, Schema, Slice, type Node as DocumentNode } from "prosemirror-model";
import { schema as basic } from "prosemirror-schema-basic";
import { addListNodes } from "prosemirror-schema-list";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";

const schema = new Schema({
  nodes: addListNodes(basic.spec.nodes.remove("image").remove("horizontal_rule"), "paragraph block*", "block"),
  marks: basic.spec.marks.update("link", {
    ...basic.marks.link.spec,
    parseDOM: [{ tag: "a[href],span[data-draft-link]", getAttrs(element) {
      const href = element.getAttribute("href") ?? element.getAttribute("data-draft-link");
      return href && /^https?:\/\//i.test(href) ? { href } : false;
    } }],
    toDOM: mark => ["span", { "data-draft-link": mark.attrs.href }, 0],
  }),
});

export function draftText(node: DocumentNode): string {
  if (node.type === schema.topNodeType && !node.textContent.trim()) return "";
  if (node.isTextblock) {
    let text = "", label = "", href = "";
    const flush = () => { text += href && label !== href ? `${label}（${href}）` : label; label = ""; };
    node.forEach(child => {
      const next = schema.marks.link.isInSet(child.marks)?.attrs.href ?? "";
      if (href !== next) { flush(); href = next; }
      label += child.text ?? "\n";
    });
    flush();
    return text;
  }
  const lines: string[] = [];
  node.forEach((child, _offset, index) => {
    const text = draftText(child);
    const marker = node.type === schema.nodes.bullet_list ? "- " :
      node.type === schema.nodes.ordered_list ? `${node.attrs.order + index}. ` : "";
    lines.push(marker ? marker + text.replace(/\n/g, "\n" + " ".repeat(marker.length)) : text);
  });
  return lines.join("\n");
}

export function insertDraftBreak(view: EditorView) {
  const transaction = view.state.tr;
  view.dispatch((transaction.selection.$from.parent.type.spec.code ? transaction.insertText("\n") :
    transaction.replaceSelectionWith(schema.nodes.hard_break.create(), true)).scrollIntoView());
}

export function createEditor(parent: HTMLElement, saved: EditorState | null,
  change: (state: EditorState, textChanged: boolean) => void) {
  const state = saved ?? EditorState.create({ schema, plugins: [
    history(), keymap({ "Mod-b": toggleMark(schema.marks.strong), "Mod-i": toggleMark(schema.marks.em),
      "Mod-z": undo, "Shift-Mod-z": redo }), keymap(baseKeymap),
  ] });
  const view = new EditorView(parent, {
    state,
    attributes: current => ({
      id: "draft", role: "textbox", "aria-multiline": "true", "aria-label": "想优化的提示词",
      "aria-placeholder": "写下想法，或粘贴原文…", spellcheck: "false",
      "data-empty": String(current.doc.childCount === 1 && current.doc.firstChild?.content.size === 0),
    }),
    clipboardTextParser(text, context) {
      const paragraphs = text.split(/\r\n?|\n/).map(line =>
        schema.nodes.paragraph.create(null, line ? schema.text(line, context.marks()) : null));
      return Slice.maxOpen(Fragment.fromArray(paragraphs));
    },
    dispatchTransaction(transaction) {
      const next = view.state.apply(transaction);
      view.updateState(next);
      change(next, transaction.docChanged);
    },
  });
  return view;
}
