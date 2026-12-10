# Task: plugin registry

src/index.js is a generated-style registry: it exports `registry` (plugin name -> function of one string) and `run(name, input)`. Three plugins are added by three different agents at the same time:

- `upper`: returns the input upper-cased.
- `reverse`: returns the input reversed.
- `count`: returns the number of whitespace-separated words in the input (a number).

Each agent puts its plugin in src/plugins/<name>.js (default export, the function) and then regenerates src/index.js in full (rewrite the whole file, do not hand-patch) so that it imports its plugin and lists it in `registry`. The registry must end up with all three plugins and keep `run` working. Do not remove another agent's plugin.

Each agent also writes its own test file in test/.
