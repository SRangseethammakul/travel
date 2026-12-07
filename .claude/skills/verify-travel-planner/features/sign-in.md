# Sign in and switch User

In development, Login shows a Google-styled button that signs in as mock User `act` without OAuth. Every page shows a dashed dev strip for switching to another seed User. Signed-out visits to trip pages redirect to `/login?next=<path>`.

## Sub-features

- `signin-mock` signs in from `/login` and lands on the `next` path (default `/trips`).
- `signin-switch` switches the signed-in User from the dev strip.
- `signin-redirect` sends a signed-out visit to `/login?next=...`, and back after sign-in.

## How to get to it (user POV)

- Open any page while signed out, or go to `/login`.
- Use the dev strip at the top of any page.

## Driving it with chrome-devtools

Preconditions:

- Doctor is healthy. To start signed out, open a new isolated context with `new_page` and `isolatedContext: "signin"` (it has no cookies), or clear the cookies for localhost:3001 in the DevTools MCP profile. `evaluate_script` can't clear `mock-user` because it is httpOnly.

- **Redirect.** Navigate to `http://localhost:3001/trips/tokyo-winter`. The URL becomes `/login?next=%2Ftrips%2Ftokyo-winter` and heading `Plan Trip` shows.
- **Mock sign-in.** Click the Google button in the form. You land on `/trips/tokyo-winter`, and the dev strip reads `ทดสอบเป็น Act`.
- **Switch.** Click the button named `ทดสอบเป็น Mint`. The strip reads `ทดสอบเป็น Mint`, and that button has `aria-pressed="true"`.
- **Proof.** Save `take_snapshot` after each step. For a read-back, `curl -s -H "Cookie: mock-user=mint" http://localhost:3001/api/me` returns Mint.

## Gotchas

- The `session` cookie wins over `mock-user`. A leftover real session makes the switcher look broken.
- The Google button only does mock sign-in when the frontend runs `next dev`. In a production build it goes to real Google OAuth, which needs credentials.
- `adam` and `eva` belong to no trip, so `/trips/tokyo-winter` sends them to `/trips` (a 404 becomes a redirect).
