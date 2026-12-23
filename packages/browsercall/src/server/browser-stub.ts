// Browsers get this file instead of the server code, so importing the server
// into a page fails when building instead of leaking secrets.
throw new Error("browsercall/server only works on the server.");
export {};
