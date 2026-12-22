# CapCut's AI rough cut (AI Lab)

Only when the user asks for CapCut's own AI to make the cut, or a task was already started this way. CapCut's editing agent makes the creative decisions on its servers; Claude passes messages. Tell the user once, before starting:

- CapCut gives no credit quote for this up front, so it may use credits.
- Claude can't check the cut's decisions as it can when it builds the cut itself.

Then wait for a yes. If the user already accepted both, go ahead.

## Start

1. Check every file's type against the live `capcut_ailab_start_edit` schema before uploading. Explain anything it doesn't accept; never drop a file silently or rename its extension to get it through.
2. Upload with `capcut-upload`. Videos use their `vid` and images their `uri` as `resource_id`, each with a unique `file_name` that keeps its real extension. Reuse files already uploaded.
3. Call `capcut_ailab_start_edit` with `assets` (in the user's order) and the user's request as `query`, including any captions or music they want. Add `platform` and `OSName` when the tool's schema has them. Keep the returned `session_id` and `next_event_id`.
4. Call `capcut_ailab_poll_edit_progress` with `session_id` and `after_event_id` set to the latest `next_event_id` (`"0"` if none was returned). While the status is `running`, wait `poll_after_ms` with a background sleep, then poll again. If a poll fails, keep the same cursor. Handle every event in order.

## When it asks for a decision

1. Wait for `loop_turn_completed`, so the whole plan has arrived. Show CapCut's plan text exactly as written, with its options. Claude Code can't show CapCut's cards, so never tell the user to click one.
2. Wait for the user's reply. Never answer for them.
3. Call `capcut_ailab_submit_plan_response` once, with `session_id`, `card_id` and `after_event_id` from the plan's `editing_plan_response`, or from the card's `context` if there is none, and the user's exact words as `response_text`. Pass a `state_capability` unchanged if the tool accepts it.
4. **Refresh first** if the plan is marked `requires_refresh: true` or has no `state_capability`: poll again from `after_event_id: "0"`, continuing past earlier turns until you reach that same pending plan, and use that poll's `next_event_id`. Never make a cursor from an event ID. If the plan is no longer pending, show the current one and ask again; never send an old answer to a different plan.
5. If the tool says the answer was already submitted or fails a state check, report it. Never submit twice.

## When the video is ready

- Show the preview link, length and any editor link. Say what's missing from the request, such as music.
- **Changes that need only the same clips:** with no plan pending, call `capcut_ailab_submit_plan_response` with the same `session_id`, the latest `next_event_id` as `after_event_id` and the user's request as `response_text`, without `card_id`. Then poll again.
- **New clips:** a running task can't take them. Offer a new rough cut with all the files.
- **Exact edits** (captions, text, music, trims): call `video_preview` with the event's `context` and `resources` unchanged to get the draft, then use `capcut-draft`. After that, AI Lab doesn't see the changes.
- This `session_id` is not a draft `session_id`.

If a tool is missing or refuses the request, say so and offer to build the cut with the main `capcut-rough-cut` workflow instead.
