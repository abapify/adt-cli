# Resolve LIMU/REPS source ownership from explicit evidence

`LIMU/REPS` is a source leaf, not enough information to choose an ADT resource.
Main programs, standalone includes, and function-group embedded includes all
share that CTS leaf type. The transport source manifest must not infer an owner
by stripping naming suffixes such as `_TOP` or `_F01`, and must not silently
query a same-named standalone program when ownership is unknown.

## Change

Resolve `LIMU/REPS` through explicit structural evidence in priority order:

1. owner identity carried by the CTS ADT URI/workbench type;
2. standalone include metadata, including `contextRef` when the include is the
   actual ADT object;
3. same-name `PROG` resolution only when the leaf is explicitly typed as a
   main-program source (`PROG/P`) or the CTS URI identifies that main program.

Function-group embedded includes require a nested metadata resource and typed
client contract that ADK does not currently expose. The manifest therefore
keeps those leaves explicitly unsupported with a typed diagnostic rather than
substituting the function group's main source. This conservative diagnostic
applies even when the nested URI names the group, because no existing typed
resource can confirm the component or expose its versions link.

When no explicit evidence establishes ownership, the manifest entry is
unsupported with a typed diagnostic instead of querying a guessed program
endpoint.

## Validation

Fixture-shaped unit coverage demonstrates the old wrong endpoint is not used
and covers: main-program leaves, standalone include `contextRef` ownership,
typed handling of function-group embedded includes, and unknown ownership. No suffix stripping
or live-system dependency is introduced.
