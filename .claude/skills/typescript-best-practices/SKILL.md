---
name: typescript-best-practices
description: TypeScript rules for this codebase covering discriminated unions, branded types, unknown over any, no unchecked casts, exhaustive switches, validation at boundaries, types derived from existing ones, and no code comments. Use when reading or editing any .ts or .tsx file.
---

# TypeScript best practices

Make wrong states impossible to represent. Validate data once, where it enters. Trust the types everywhere inside.

| Rule | Summary |
| --- | --- |
| Discriminated unions | Model variants with a `kind` literal so impossible states can't be represented. No bags of optional fields. |
| Branded types | Brand primitives that are easy to mix up (user IDs, event IDs, ISO date strings) with `& { readonly __brand: "X" }`. Create them only through a function that validates. |
| unknown over any | External data is `unknown`. `any` turns off type checking everywhere it touches. |
| No `as` casts | Every `as` is a runtime crash waiting. Cast only right after validation. `as const` is fine. |
| Narrowing order | Discriminant switch, then `in`, then `typeof` or `instanceof`, then a user-defined type guard, and `as` last. |
| Type guards | Must actually check what they claim. A lying guard is worse than `as`, because the bug hides behind a name that says it's safe. Name them `isX` or `hasX`. |
| Exhaustiveness | Put `const _exhaustive: never = x;` in `default` arms so adding a variant breaks the build. |
| `satisfies` over `as` | Checks a value against a type without widening its literal types. |
| Boundary validation | Validate where data crosses in, then trust the types inside. |
| Derived types | Reach for `Pick`, `Omit`, `Parameters`, `ReturnType`, `Awaited`, `typeof` and generated database types before declaring a new interface. |
| Object args | Pass one object instead of positional arguments so order documents itself. Skip on hot paths (per-frame render, tokenizers, parsers). |
| No comments | No comments, JSDoc or commented-out code. If code needs explaining, rename things or extract a function until it doesn't. |

## Boundaries in this project

Treat these as `unknown` until validated with the schema library the project already uses (check package.json; don't add one without asking):

- Request bodies, route params and URL search params.
- LLM output from quick-add parsing.
- Canvas and ICS feeds, and text extracted from uploaded syllabus PDFs.
- localStorage and anything else read from the browser.
- Third-party API responses.

Rows read through the typed Supabase client use its generated types. Regenerate them after a migration instead of hand-writing row types.

## Before finishing

Run the typecheck and lint scripts. Zero errors, and no new `any`, `@ts-ignore`, `@ts-expect-error` or lint-disable lines.
