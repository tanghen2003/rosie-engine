declare const APPROXIMATED_MATH: readonly ["sin", "cos", "tan", "asin", "acos", "atan", "atan2", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "exp", "expm1", "log", "log1p", "log2", "log10", "pow", "cbrt", "hypot"];
declare const NON_DETERMINISTIC_GLOBALS: readonly ["Date", "performance", "crypto", "setTimeout", "setInterval", "requestAnimationFrame", "fetch", "localStorage", "sessionStorage", "navigator", "document", "window"];
declare const DETERMINISM_RULES: {
    readonly 'no-restricted-properties': readonly ["error", {
        readonly object: "Math";
        readonly property: "random";
        readonly message: "Not replayable: use a generator seeded from the run start, kept in the state.";
    }, ...{
        object: string;
        property: "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "atan2" | "sinh" | "cosh" | "tanh" | "asinh" | "acosh" | "atanh" | "exp" | "expm1" | "log" | "log1p" | "log2" | "log10" | "pow" | "cbrt" | "hypot";
        message: string;
    }[]];
    readonly 'no-restricted-globals': readonly ["error", ...{
        name: "Date" | "performance" | "crypto" | "setTimeout" | "setInterval" | "requestAnimationFrame" | "fetch" | "localStorage" | "sessionStorage" | "navigator" | "document" | "window";
        message: string;
    }[]];
    readonly 'no-restricted-syntax': readonly ["error", {
        readonly selector: "BinaryExpression[operator='**'], AssignmentExpression[operator='**=']";
        readonly message: "`**` is Math.pow: May differ between JavaScript engines, so replays can diverge: use fixedSin / fixedCos / fixedAtan2 / isqrt from @rosie-engine/core. For integer powers, multiply.";
    }];
};
export { DETERMINISM_RULES, APPROXIMATED_MATH, NON_DETERMINISTIC_GLOBALS };
