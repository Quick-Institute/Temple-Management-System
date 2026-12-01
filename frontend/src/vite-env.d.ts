/// <reference types="vite/client" />

/*
 * Ambient type declarations for the whole app: TypeScript picks this file up through
 * `tsconfig.app.json` -> include, so no module imports it. It describes the assets Vite serves
 * (`import logo from './logo.svg'`), which is why it looks unused to a dependency graph.
 */

declare module "*.css";
declare module "*.svg" {
    const src: string;
    export default src;
}
declare module "*.png" {
    const src: string;
    export default src;
}
declare module "*.jpg" {
    const src: string;
    export default src;
}
declare module "*.jpeg" {
    const src: string;
    export default src;
}
declare module "*.webp" {
    const src: string;
    export default src;
}