// The host transports owned buffers. Layout, cancellation, reduction,
// validation and publication are all implemented by the Rust modules.
function detailWorker(getApi, loadModule, wake, signal) {
  let thread, ready, disabled = false, timeout;
  function stop() {
    clearTimeout(timeout);
    thread?.terminate();
    thread = null;
    disabled = true;
  }
  signal.addEventListener('abort', stop, {once: true});
  function fail() {
    if (disabled) return;
    stop();
    getApi().detail_done(0);
    wake();
  }
  function run() {
    let module;
    self.onmessage = ({data}) => {
      if (data instanceof WebAssembly.Module) {
        module = new WebAssembly.Instance(data).exports;
        return;
      }
      const start = module.reserve(data.byteLength / 4);
      if (!start) throw Error('Worker allocation failed');
      new Uint8Array(module.memory.buffer,start,data.byteLength).set(new Uint8Array(data));
      const size = module.reduce_packet(data.byteLength);
      if (!size) throw Error('Worker packet rejected');
      const address = module.reserve(1);
      const output = module.memory.buffer.slice(address, address+size);
      self.postMessage(output,[output]);
    };
  }
  async function create() {
    const module = await WebAssembly.compile(await loadModule());
    if (disabled) return;
    const url = URL.createObjectURL(new Blob(['('+run.toString()+')()'],{type:'text/javascript'}));
    try { thread = new Worker(url); }
    finally { URL.revokeObjectURL(url); }
    thread.onerror = event => {event.preventDefault();fail();};
    thread.onmessageerror = fail;
    thread.onmessage = ({data}) => {
      if (disabled) return;
      clearTimeout(timeout);
      const api = getApi();
      const ptr = api.detail_alloc(data.byteLength);
      if (!ptr) {fail();return;}
      new Uint8Array(api.memory.buffer, ptr, data.byteLength).set(new Uint8Array(data));
      api.detail_done(data.byteLength);
      wake();
    };
    thread.postMessage(module);
  }
  return (address, length) => {
    if (disabled || typeof Worker === 'undefined') return 0;
    const packet = getApi().memory.buffer.slice(address,address+length);
    ready ??= create();
    timeout = setTimeout(fail, 30000);
    ready.then(() => {
      if (!disabled) thread.postMessage(packet,[packet]);
    }).catch(fail);
    return 1;
  };
}
