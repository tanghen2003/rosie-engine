// Physical aliases are independent; the game chooses the alias policy.
function heldWithAliases(
  input: ReadonlySet<string>,
  key: string,
  aliases: Readonly<Record<string, string>>,
): boolean {
  return (
    input.has(key) || Object.keys(aliases).some((code) => aliases[code] === key && input.has(code))
  );
}
export { heldWithAliases };
