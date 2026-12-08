// sql.js build with the WASM embedded in the JS (no .wasm file to serve); same API as "sql.js"
declare module "sql.js/dist/sql-wasm-inline.js" {
  import initSqlJs from "sql.js";
  export default initSqlJs;
}
