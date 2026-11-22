import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
const eslintConfig = [...nextCoreWebVitals, ...nextTypescript, {
  rules: {
    // TypeScript rules
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/no-unused-vars": "warn",
    "@typescript-eslint/no-non-null-assertion": "off",
    "@typescript-eslint/ban-ts-comment": "error",
    "@typescript-eslint/prefer-as-const": "off",
    "@typescript-eslint/no-unused-disable-directive": "off",
    
    // React rules
    "react-hooks/exhaustive-deps": "warn",
    "react-hooks/purity": "off",
    // The SPA legitimately fetches data in mount effects; this rule (React
    // compiler era) flags every fetch-on-mount as an error. Off until a
    // deliberate migration to a data layer (e.g. TanStack Query).
    "react-hooks/set-state-in-effect": "off",
    "react-hooks/refs": "off",
    "react-hooks/globals": "off",
    "react/no-unescaped-entities": "off",
    "react/display-name": "off",
    "react/prop-types": "off",
    "react-compiler/react-compiler": "off",
    
    // Next.js rules
    "@next/next/no-img-element": "warn",
    "@next/next/no-html-link-for-pages": "off",
    
    // General JavaScript rules
    "prefer-const": "off",
    "no-unused-vars": "off",
    "no-console": "off",
    "no-debugger": "off",
    "no-empty": "off",
    "no-irregular-whitespace": "off",
    "no-case-declarations": "off",
    "no-fallthrough": "off",
    "no-mixed-spaces-and-tabs": "off",
    "no-redeclare": "off",
    "no-undef": "off",
    "no-unreachable": "off",
    "no-useless-escape": "off",

    // [DS-2] Theme-surface guard: raw bg-white on JSX className literals is banned.
    // Overlay surfaces must use tokens (bg-background/bg-card text-foreground) or an
    // opacity scrim (bg-white/10) over a FIXED dark surface. Matches string literals
    // and template-literal chunks inside className (incl. cn(...) args); the
    // TemplateElement selector mirrors the Literal pattern exactly.
    "no-restricted-syntax": ["warn", {
      selector: "JSXAttribute[name.name='className'] Literal[value=/bg-white(?![-\\w\\/])/]",
      message: "Raw bg-white breaks dark mode — use tokens (bg-background/bg-card + text-foreground) or an opacity scrim (bg-white/<n>) over a fixed dark surface.",
    }, {
      selector: "JSXAttribute[name.name='className'] TemplateElement[value.raw=/bg-white(?![-\\w\\/])/]",
      message: "Raw bg-white breaks dark mode — use tokens (bg-background/bg-card + text-foreground) or an opacity scrim (bg-white/<n>) over a fixed dark surface.",
    }],
  },
}, {
  ignores: [
    "node_modules/**",
    ".next/**",
    ".next*/**",
    ".next-test/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "examples/**",
    "skills/**",
    "tests/**",
    "db/**",
    "public/**",
    "qa-artifacts/**",
  ]
}];

export default eslintConfig;
