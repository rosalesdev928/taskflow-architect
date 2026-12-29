# Frontend

[Español](frontend.md) · [Index](../README.en.md#documents)

React 19 with Vite, served by Nginx as static files.

## Screens

| Screen   | What it offers                                                     |
| -------- | ------------------------------------------------------------------ |
| Sign-in  | Enter or create an account                                         |
| Board    | See the tasks by status, drag them and add them quickly            |
| List     | The same tasks in rows, filtered by status                         |
| Overview | Totals, overdue, completed in 14 days and the report of the worker |

![Sign-in](images/login.png)

![Board in the dark theme](images/board-dark.png)

![Overview](images/overview.png)

The search (`Ctrl K` or `⌘ K`), the priority and the project filter the board and the list. The section and the project are part of the address, so reloading, going back or saving a link works.

## Organization

| Folder or file                                     | Contents                                          |
| -------------------------------------------------- | ------------------------------------------------- |
| `http.ts`                                          | One request: a 15-second limit and uniform errors |
| `session.ts`                                       | Sign in, sign out and refresh the token           |
| `api.ts`                                           | One function per endpoint, with its types         |
| `auth`, `tasks`, `projects`, `overview`, `reports` | One folder per feature                            |
| `i18n`                                             | Texts in Spanish and English                      |
| `styles`                                           | Own CSS, without a framework                      |

## Data

TanStack Query keeps the answers and asks again after every change. There is no separate global state.

- **Moving a task** shows at once. If the API refuses, it goes back to its place with a notice.
- **If someone else changed the task**, the user is told and nothing typed is lost.
- **When the user changes**, a new cache is created, so nobody sees the data of others.
- **Without a connection**, an error with a retry option appears, instead of waiting in silence.

## Session

The access token is only in memory. `localStorage` holds the user id, the last report, the theme and the language; no credentials.

All the tabs share the cookie, so a browser lock (`navigator.locks`) lets only one renew it at a time. Signing out in one tab signs out in all of them.

## Languages

The **ES | EN** switch changes every text and date without reloading. The texts are in [`es.ts`](../apps/web/src/i18n/es.ts) and [`en.ts`](../apps/web/src/i18n/en.ts). English uses the type of Spanish: if a translation is missing, the type check fails. What the user writes is not translated.

## Theme

Light, dark or the one of the system. Colors are variables with `light-dark()`, and [`theme.js`](../apps/web/public/theme.js) applies the chosen one before the page is drawn, so it does not flash.

## Accessibility

- Dragging is never the only way: every card has buttons to move it.
- Dialogs return the focus to what opened them.
- Notices are announced to screen readers.
- The browser tests check the screens with axe, in light and dark themes, on desktop and phone.

## Security in the browser

The content policy is `default-src 'self'`: no inline code or code from other sites runs. Fonts and icons are served by the application itself.
