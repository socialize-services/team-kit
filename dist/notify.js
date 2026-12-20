/**
 * The Telegram hub's sender: tell Socialize HQ what happened, and HQ's one
 * bot says it to the people who run the business — our team, in the
 * project's topic of the team group, and the client's owners and staff, in
 * their own group. Guests and customers are never told this way: they stay
 * on WhatsApp.
 *
 * The app keeps one key, made in HQ's Settings → Telegram → Projects, and
 * passes it in; the kit reads no environment of its own. Never throws: a hub
 * that cannot be reached must not stop a booking from saving.
 *
 * An event may carry buttons; a press comes back to the app's callback,
 * which reads it with `verifyPress` from `@socialize/team-kit/press`. A
 * client with more than one branch keeps a group per branch: the event names
 * its branch with `scope`. An event fills the one design every Telegram card
 * is laid out in (`context`, `status`, `details`, `tags`), keeps one living
 * card up to date (`follow: "update"` with `timeline_line`), can be claimed
 * ("I'll handle it") and can escalate when nobody presses in time.
 */
import { errorText } from "./error-text.js";
import { callHq } from "./hq.js";
export const HUB_URL = "https://socialize.qa/api/notify";
/** A branch key as HQ reads it: "al-sadd", "west-bay". */
export const SCOPE_KEY = /^[a-z0-9-]{1,40}$/;
export async function notify(config, event) {
    let payload;
    try {
        payload = JSON.stringify(event);
    }
    catch (error) {
        return { ok: false, error: errorText(error) };
    }
    const body = await callHq(config.url ?? HUB_URL, config.key, { method: "POST", body: payload }, config.timeoutMs ?? 8000, true);
    if (!body.ok)
        return { ok: false, error: body.error, ...(body.unsure ? { unsure: true } : {}) };
    return { ok: true, sent: body.sent ?? 0, missing: body.missing ?? [] };
}
