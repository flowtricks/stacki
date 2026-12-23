// Where a pick in the composer's menus goes. Pure, so it is tested without a browser.

/**
 * `chat` when the pick changes this chat, `next-chats` when it is only remembered for chats that start later.
 *
 * A chat with messages has a session of its own even while no process holds it (reopened after a restart, its settings
 * not reported yet), and it never takes the remembered values. A pick there that was only remembered changed nothing
 * the next message used, so it goes to the chat, which opens its session to take it.
 */
export function pickTarget(chat: { readonly live: boolean; readonly started: boolean }): 'chat' | 'next-chats' {
  if (chat.live) {
    return 'chat';
  }
  return chat.started ? 'chat' : 'next-chats';
}
