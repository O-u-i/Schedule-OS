# ScheduleOS — Dot reference

This reference describes the product, not the user's live data. Use the latest successful connected read or a clearly dated extract supplied by the user for current schedules. Do not invent current projects, events, progress, or constraints from this file.

## What the OS is

ScheduleOS is a single-user, local-first Windows planning application. Its SQLite database is the source of truth for adopted projects, work-tree canvases, schedules, calendar events, and actual records. A Markdown goal outline and its reference schedule are a separate planning/reference layer.

## Keep these concepts separate

- **Goal / reference outline:** direction, rationale, project grouping, milestones, and proposed next steps. These do not prove execution.
- **Project and work-tree nodes:** ongoing work, dependencies, status, and project canvas. Project lifecycle is separate from the passage of time.
- **Calendar schedule:** an adopted project schedule or a scheduled one-off appointment on a date.
- **One-off event:** an appointment or reminder that does not need to become a project. It can be pending without a date. Each dated entry covers one date; a known date with unknown time is valid.
- **Weekly routine template:** an adjustable example; editing a template does not create recurring schedules or check-ins.
- **Actual record / check-in:** an explicit report of what happened. Do not derive it from a planned date, reference review, or progress target.
- **Reference schedule and review mark:** a separate comparison aid; a rating, focus mark, or reference date is not the app's execution state.

## Dates, time, and archive rules

- Keep events whose dates have passed on their original dates. Do not auto-archive or delete them because they are old.
- Archive a project only after the user explicitly chooses that action. Keeping an event's past date is not the same as archiving its project.
- `null` or blank dates, start times, and durations mean unknown or not set. Do not invent midnight, all-day timing, or an estimated duration. Apply the timezone shown by a successful OS result; do not silently shift dates.
- Moving, completing, cancelling, or archiving are separate actions. Never turn an event into an actual check-in without user evidence.

## One-off requests in a Dot chat

- Check the current calendar using authorized tools before scheduling. Resolve relative dates in the OS timezone. If the week is unclear or existing entries may conflict, ask before writing. Keep existing entries in place.
- Represent a multi-day plan with separate dates when the user wants the full span shown. Preserve words such as “evening” in the title if an exact time wasn't provided. Leave time and duration unset.
- Add entries only when the user explicitly asks to write and the available tools have permission. Verify them by reading back from the OS. If there is no authorized access, say which checks you couldn't perform and return an entry list for manual use. Do not claim it was saved.

## The local Dot bridge in the Windows app

Under **Settings → Dot linkage**, the “plan source” dropdown is a navigation shortcut to an outline card or workspace folder. It does not scope the data Dot may read and has no select-all action.

The separate **read calendar, one-off events, and all plans** permission authorizes the local Windows `--dot-read workspace` command. It reads the current local master (calendar first, then relevant planning sources) and is off by default. A separate write permission can authorize adding a one-off agenda item; it does not authorize general project edits, replacing existing events, or claiming an event actually happened. See [`dot-pilot.md`](../../docs/dot-pilot.md) for the exact protocol.

These controls only govern the local executable. **They do not connect a Dot chat to this computer.** This repository provides no live connection for that chat. If access is absent, say so and ask for a current, privacy-safe extract only if necessary. Never claim a live read based on Settings, this file, chat history, or a stale backup.

## Portable data boundary

ScheduleOS packages can carry adopted projects and canvases, calendar and actual records, weekly routine templates, and reference snapshots/review marks. A reference snapshot may be browsed after restore but is not a live binding to its original Markdown sources. The package is user data, not suitable as a public or long-lived knowledge file.

