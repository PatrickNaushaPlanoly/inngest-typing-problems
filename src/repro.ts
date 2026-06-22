import { Inngest, Middleware } from "inngest";

/**
 * Minimal reproduction of an Inngest type-inference bug.
 *
 * `step.run`'s return type is
 *   Promise<ApplyAllMiddlewareTransforms<MergedMiddleware<...>, Awaited<U>>>
 *
 * With NO middleware that is bare `Jsonify<U>` and works. With middleware it
 * folds one `ApplyMiddlewareStaticTransform<...>` conditional layer per
 * middleware around `Jsonify` (`ApplyMiddlewareTransformsInternal` in
 * inngest/components/InngestStepTools.d.ts).
 *
 * Two conditions together trip TypeScript's instantiation recursion guard:
 *   1. the client has >= 2 middleware, and
 *   2. a returned array element has at least one OPTIONAL property beyond the
 *      one being read (the `Jsonify` -> `UndefinedToOptional` path).
 *
 * When tripped, TS does NOT emit TS2589 ("excessively deep"); it SILENTLY
 * degrades the element to `JsonifyObject<{}>`, so property access fails (TS2339).
 *
 * The middleware threshold is COUNT, not content: two trivial, do-nothing
 * middleware reproduce it. One middleware (of any kind) does not.
 */

// Reproduces: the element has an optional property (`label?`) beyond `mediaId`.
type Widget = { media: { mediaId: string; label?: string }[] };
// Does NOT reproduce: identical but with the optional property removed.
type MinimalWidget = { media: { mediaId: string }[] };

const widgetValue: Widget = { media: [] };
const minimalValue: MinimalWidget = { media: [] };

// Two no-op middleware. They declare no output transform and do nothing at the
// type level; their mere presence (count >= 2) is what matters.
class MiddlewareA extends Middleware.BaseMiddleware {
  readonly id = "a";
}
class MiddlewareB extends Middleware.BaseMiddleware {
  readonly id = "b";
}

const triggers = [{ event: "demo/event" }];

// 0 middleware: `widget.media[number]` resolves to the full element shape. ✅
const client0 = new Inngest({ id: "client-0mw" });
client0.createFunction({ id: "f0", triggers }, async ({ step }) => {
  const widget = await step.run("load", async () => widgetValue);
  const mediaId: string = widget.media[0].mediaId; // OK
  return mediaId;
});

// 1 middleware: still resolves fully. ✅
const client1 = new Inngest({ id: "client-1mw", middleware: [MiddlewareA] });
client1.createFunction({ id: "f1", triggers }, async ({ step }) => {
  const widget = await step.run("load", async () => widgetValue);
  const mediaId: string = widget.media[0].mediaId; // OK
  return mediaId;
});

// 2 middleware + an optional property: element degrades to `JsonifyObject<{}>`. ❌
//   error TS2339: Property 'mediaId' does not exist on type 'JsonifyObject<{}>'.
// No TS2589 is emitted — it degrades silently.
const client2 = new Inngest({
  id: "client-2mw",
  middleware: [MiddlewareA, MiddlewareB],
});
client2.createFunction({ id: "f2", triggers }, async ({ step }) => {
  const widget = await step.run("load", async () => widgetValue);
  const mediaId: string = widget.media[0].mediaId; // <- BUG: TS2339 here
  return mediaId;
});

// CONTRAST: same 2 middleware, but the element type has no optional property.
// Removing the optional field makes the bug disappear — this compiles. ✅
client2.createFunction({ id: "f3", triggers }, async ({ step }) => {
  const widget = await step.run("load", async () => minimalValue);
  const mediaId: string = widget.media[0].mediaId; // OK (no optional field)
  return mediaId;
});
