# `src/` — Application Source

Root of all application source code. Everything here is bundled by Vite.

## File Overview

| File | Purpose |
|---|---|
| `main.jsx` | React entry point. Creates root, renders `<App />` inside `<AuthProvider>` and `StrictMode`. Imports `index.css`. |
| `App.jsx` | Root component. Defines all routes, auth guards (`RequireAuth`, `RequireRole`, `RedirectByRole`), and route definitions per role. |
| `api.js` | Centralized Axios instance with JWT interceptors. Exports all API functions (auth, vehicles, cameras, logs). |
| `index.css` | Global stylesheet (~1660 lines). Contains the full design system: CSS variables, layout, landing page, auth pages, dashboard, tables, modals, buttons, forms, animations. |
| `App.css` | Legacy Vite template styles — currently unused. Safe to remove. |

## Subdirectories

| Directory | Contents |
|---|---|
| `components/` | Reusable UI components (`Sidebar.jsx`, `MobileHeader.jsx`, `AlertToast.jsx`) |
| `context/` | React contexts. `AuthContext.jsx` — global auth state, user object, and role. |
| `pages/` | Route-level page components (`Landing`, `Login`, `Signup`, `Dashboard`, `Vehicles`, `Cameras`, `Logs`, `Alerts`, `LiveMap`) |
| `pages/guard/` | Guard-specific pages. `ManualEntry.jsx` — gate entry/exit form for the GUARD role. |
| `api/` | Per-domain API service modules (`auth.service.js`, `scan.service.js`, etc.) and `client.js` (Axios instance). |
| `assets/` | Bundled static assets (imported in code, processed by Vite) |

## Adding New Files

- **New pages** → Add to `pages/` and register the route in `App.jsx`
- **New guard-only pages** → Add to `pages/guard/` and wrap the route with `<RequireRole role="GUARD">`
- **New shared components** → Add to `components/`
- **New API functions** → Add to the relevant `api/*.service.js` file
- **New styles** → Extend `index.css` or create component-scoped CSS files

## Auth & RBAC

All auth state is managed by `context/AuthContext.jsx`. Every component that needs user info or role access should use the `useAuth()` hook — never read from `localStorage` directly.

```jsx
import { useAuth } from '../context/AuthContext';

function MyComponent() {
  const { user, isAdmin, isGuard } = useAuth();
  // user = { id, email, role, isVerified }
}
```

**Route protection** is handled in `App.jsx` with two guards:

| Guard | Usage | Behaviour |
|---|---|---|
| `<RequireAuth>` | Any authenticated user | Redirects to `/login` if not logged in |
| `<RequireRole role="ADMIN">` | Admin-only pages | Redirects to `/forbidden` if wrong role |
| `<RequireRole role="GUARD">` | Guard-only pages | Redirects to `/forbidden` if wrong role |

Full RBAC documentation: see `Backend/RBAC.md`
