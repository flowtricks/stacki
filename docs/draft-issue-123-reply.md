Thanks for the clear report, and sorry for the trouble. This one was a bug in Stacki, not something you did.

**What went wrong:** Stacki runs Claude's own sign-in in the background and opens the sign-in page it prints. That address is long, and it sometimes reaches Stacki in two pieces. Stacki opened the page as soon as it saw the first piece, so your browser got an address cut short. The page still loaded and sent you the email. But when you clicked the emailed link, Claude no longer had the part of the request that says where to send you back (`redirect_uri`), so it showed "Invalid OAuth Request". Stacki was still waiting for a sign-in that could never finish, so it timed out after 5 minutes.

**The fix:** Stacki now waits for the whole address and checks it has everything a sign-in needs before opening it. If it can't read a complete address, it says so straight away instead of waiting 5 minutes. The fix will be in the next update (1.4.x).

**Until then, either of these should get you in:**

- Sign in once in a terminal: run `claude` (or `claude auth login`), finish the sign-in in your browser, then reopen Stacki. Stacki uses that same sign-in.
- Or, on the Claude sign-in page, use **Continue with Google** instead of the emailed link.

If you use the emailed link, open it in the same browser that showed the sign-in page.

Let us know if it still doesn't work after the update.
