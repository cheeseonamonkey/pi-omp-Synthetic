# Agent development guidance

- Maintain one shared Synthetic core and thin Pi/OMP adapters. Reuse existing modules rather than creating competing implementations or projects.
- Read SPEC.md and the existing tests before changing behavior. Add regression coverage before fixing defects.
- Preserve exact model identity and authoritative availability from the Synthetic /openai/v1/models roster. Never invent billing rates or silently substitute models. Selection requires verified pricing and verified limits.
- Keep host-specific behavior in adapters and reuse native host transport and UI.
- Run shared contracts and isolated native-host tests before claiming compatibility. Do not suppress failures or use live credentials in fixtures.
- Keep README.md user-facing; document architectural decisions in SPEC.md.
