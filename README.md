# inngest-typing-problems

Minimal reproduction: **`step.run`'s output type silently degrades to
`JsonifyObject<{}>` when a client has ≥ 2 middleware and a returned array element
has an optional property.**

## TL;DR

`step.run` types its output as:

```ts
Promise<ApplyAllMiddlewareTransforms<MergedMiddleware<...>, Awaited<U>>>
```

- **0 middleware** → resolves to bare `Jsonify<U>` → correct.
- **≥ 1 middleware** → folds one `ApplyMiddlewareStaticTransform<...>` conditional
  layer **per middleware** around `Jsonify` (`ApplyMiddlewareTransformsInternal`).

Two conditions together trip TypeScript's instantiation recursion guard:

1. the client has **≥ 2 middleware**, and
2. a returned array element has **at least one optional property** beyond the one
   being read (this exercises `Jsonify`'s `UndefinedToOptional` path, which adds
   the extra instantiation depth).

When tripped, TS does **not** emit `TS2589` ("excessively deep…"). It **silently**
degrades the element type to `JsonifyObject<{}>`, so property access fails with
`TS2339`.

Both knobs are minimal and independent:

| Middleware | Element type | `widget.media[0].mediaId` |
|------------|--------------|---------------------------|
| 0          | `{ mediaId; label? }` | OK ✅ |
| 1          | `{ mediaId; label? }` | OK ✅ |
| **2**      | **`{ mediaId; label? }`** | **TS2339** ❌ |
| 2          | `{ mediaId }` (no optional) | OK ✅ |
| 2          | `{ mediaId; label }` (required, not optional) | OK ✅ |

The middleware threshold is **count, not content** — two trivial, do-nothing
`Middleware.BaseMiddleware` subclasses reproduce it. And removing the single
optional property (or making it required) makes the bug disappear.

## Versions

| Package    | Version |
|------------|---------|
| typescript | 6.0.3   |
| inngest    | 4.7.0   |

(Originally observed on inngest 4.2.6 + typescript 5.7.3; the relevant
`step.run` / `ApplyAllMiddlewareTransforms` typings are unchanged in 4.7.0.)

## Reproduce

```bash
npm install
npm run check
```

Expected output — a single error, at the 2-middleware + optional-field case only:

```
src/repro.ts(70,43): error TS2339: Property 'mediaId' does not exist on type 'JsonifyObject<{}>'.
```

Every other function in [`src/repro.ts`](./src/repro.ts) — fewer middleware, or
the same two middleware over an element type with no optional property —
type-checks cleanly. No `TS2589` is emitted in any case.

## Notes / possible upstream fix

`ApplyMiddlewareTransformsInternal` nests a conditional type per middleware even
when a middleware declares no output transform. Short-circuiting identity
transforms (skipping middleware without a `transformOutput`), or applying
`Jsonify` once outside the fold, would lower the instantiation depth and likely
avoid tripping the recursion guard.

### Workaround

Assert the (JSON-serialized) shape at the `step.run` boundary:

```ts
const widget = (await step.run("load", async () => widgetValue)) as Widget;
```
