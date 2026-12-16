window.__ModuleLoader__.load({
  id: 'dsh-resize-hotzones',
  factory(require) {
    const CSS = `
/* dsh-resize-hotzones: enlarge the invisible drag hot zones of the frame layout. */

/* --- 1. Column drag handles (sidebar + right panel divider) ---------------
   Host ships an 8px strip centered on the column border (AppFrame.module.css
   .handle; JS positions it with inline left = divider x). v1.0.0 straddled
   the border 22px wide (margin-left -11px). That turned out to swallow the
   vertical scrollbar BOTH columns keep hugging the divider from the scroller
   side (sidebar list "quietBars" at the left divider, conversation scrollbar
   at the right divider): a native scrollbar only engages when the topmost
   hit-test target at that point is the scroller itself, so any overlay over
   the strip converts scrollbar presses into sidebar resizes (user-reported
   2026-12-06, probe-verified). v1.1.0 therefore anchors the widened strip
   ENTIRELY on the non-scroller side (margin-left 0 = fully right of the
   divider, which is the chat column for the left handle and the panel for
   the right handle) and clips the top-bar / bottom horizontal-scrollbar-tip
   rows out of the hit zone with clip-path, keeping divider-edge furniture
   clickable. Hover/drag behaviour stays host-owned. */
div[data-side='sidebar'],
div[data-side='rightbar'] {
  width: 22px !important;
  margin-left: 0px !important;
  clip-path: inset(64px 0 44px 0) !important;
}

/* A quiet hover pill so the handle can be found: a 3px bar in the theme's
   scrollbar tint, still centered ON the column border (pure visual,
   pointer-events none), fading in only while the pointer is over the strip.
   top/bottom sit inside the clip so the pill is never cut in half. Drag
   state leaves it on. */
div[data-side='sidebar']::after,
div[data-side='rightbar']::after {
  content: '';
  position: absolute;
  top: 72px;
  bottom: 52px;
  left: -1.5px;
  width: 3px;
  border-radius: 3px;
  background: var(--dsw-alias-scrollbar-bg-l1, rgba(128, 128, 128, 0.4));
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms ease;
}

div[data-side='sidebar']:hover::after,
div[data-side='rightbar']:hover::after,
div[data-side='sidebar'][data-dragging]::after,
div[data-side='rightbar'][data-dragging]::after {
  opacity: 1;
}

/* --- 2. Conversation width handles ---------------------------------------
   Host ships a 10px strip parked 24px OUTSIDE the content column edge
   (ConversationRoot.module.css .widthHandle). That 24px gap is load-bearing:
   it is where the user starts cross-line text selections from the empty
   margin beside the text, so the strip must NOT hug the column. Keep the
   host gap exactly, only widen the strip 10 -> 24px, clamped to keep an 8px
   safe zone against the sidebar / scrollbar side.
   2026-12-16 (v1.2.0): the updated host anchors the strips ITSELF and
   compensates the docked Session panel (environment / subagents / background
   tasks) with ± --dsh-chat-end-inset / 2 — the column shifts left by half
   the inset while the panel is open. v1.1.0 pinned left/right to the
   panel-free formula, so the strips stayed put while the column moved:
   probe (1600x900) showed the left strip 69px inside the text and the right
   one on top of the panel. The pins are gone — position stays host-owned,
   so the gap and the panel offset both follow for free; only the widened
   width remains, its clamp extended by the same inset math (the start
   gutter loses half the inset, the end gutter gains it). */
div[data-width-handle][data-side='left'] {
  width: min(24px, calc((100% - var(--dsh-chat-end-inset, 0px) - var(--dsh-chat-content-width, 720px)) / 2 - 24px - 8px)) !important;
}

div[data-width-handle][data-side='right'] {
  width: min(24px, calc((100% + var(--dsh-chat-end-inset, 0px) - var(--dsh-chat-content-width, 720px)) / 2 - 24px - 8px)) !important;
}

/* The glow that follows the pointer during drag keeps the host geometry but
   is pulled to the strip's inner edge and thickened one pixel, so it still
   reads as "the edge out there" and is a touch easier to spot on hover. */
div[data-width-handle][data-side='left']::after {
  right: 2px !important;
  width: 3px !important;
}

div[data-width-handle][data-side='right']::after {
  left: 2px !important;
  width: 3px !important;
}
`;

    return {
      apply(ctx) {
        const style = document.createElement('style');
        style.id = 'dsh-resize-hotzones';
        style.textContent = CSS;
        document.head.appendChild(style);
        if (ctx && typeof ctx.effect === 'function') {
          ctx.effect(() => () => {
            const mine = document.getElementById('dsh-resize-hotzones');
            if (mine !== null) mine.remove();
          });
        }
      },
    };
  },
});
