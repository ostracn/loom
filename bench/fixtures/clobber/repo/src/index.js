// GENERATED registry: regenerate this whole file whenever a plugin is added.
export const registry = {}

export function run(name, input) {
  const fn = registry[name]
  if (!fn) throw new Error('unknown plugin: ' + name)
  return fn(input)
}
