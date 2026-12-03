type Slots = {
  has(name: string): boolean;
  render(name: string): Promise<string>;
};

/** Ignores empty and comment-only slots. Used by Button, NavLink, and slotted form, interactive, typography, and wrapper components. */
export async function slotContent(
  slots: Slots,
  name = "default",
): Promise<string> {
  if (!slots.has(name)) return "";
  // Removal repeats until no comment is left: one pass can join the text around a comment into a new one.
  let text = await slots.render(name);
  let previous: string;
  do {
    previous = text;
    text = text.replace(/<!--[\s\S]*?--!?>/g, "");
  } while (text !== previous);
  return text.trim();
}
