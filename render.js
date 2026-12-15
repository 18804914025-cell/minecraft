/* ==========================================================================
   我的世界 10.9 —— 图形渲染器索引
   --------------------------------------------------------------------------
   本文件位于根目录，是唯一由 index.html 直接引用的渲染器文件。
   index.html 只引用 /scripts/ 下（不含子目录）的游戏逻辑文件；
   三个渲染器分别放在 /scripts/WebGL1、/scripts/WebGL2、/scripts/WebGPU，
   由本文件按 IndexedDB 中记录的当前渲染器，按顺序同步注入其中一组，
   避免三套渲染器一股脑全部加载。

   路径全部直接写成子文件路径字面量，不做当前 URL 拼接。
   ========================================================================== */
(function (global) {
    'use strict';

    /* 三个渲染器的所有文件绝对路径（按加载顺序） */
    var RENDERER_PATHS = {
        webgl1: [
            '/scripts/WebGL1/01-context.js',
            '/scripts/WebGL1/02-shaders.js',
            '/scripts/WebGL1/03-resources.js',
            '/scripts/WebGL1/04-renderer.js',
            '/scripts/WebGL1/05-bootstrap.js'
        ],
        webgl2: [
            '/scripts/WebGL2/01-context.js',
            '/scripts/WebGL2/02-shaders.js',
            '/scripts/WebGL2/03-resources.js',
            '/scripts/WebGL2/04-renderer.js',
            '/scripts/WebGL2/05-bootstrap.js'
        ],
        webgpu: [
            '/scripts/WebGPU/01-context.js',
            '/scripts/WebGPU/02-shaders.js',
            '/scripts/WebGPU/03-resources.js',
            '/scripts/WebGPU/04-renderer.js',
            '/scripts/WebGPU/05-bootstrap.js'
        ]
    };

    var RENDERER_INFO = {
        webgl1: { id: 'webgl1', name: 'WebGL1', note: '默认渲染器，兼容性最好', experimental: false },
        webgl2: { id: 'webgl2', name: 'WebGL2', note: 'GLSL ES 3.00 图形后端，原生 uint 索引与实例化绘制', experimental: true },
        webgpu: { id: 'webgpu', name: 'WebGPU', note: '全新图形后端（WGSL / 显式资源绑定 / 独立渲染目标）', experimental: true }
    };

    var DEFAULT_ID = 'webgl1';
    var DB_NAME = 'MCRendererDB';
    var DB_STORE = 'settings';
    var DB_KEY = 'active';
    var LS_KEY = 'mc_active_renderer';
    var RELOAD_FLAG = 'mc_renderer_reloaded';

    function readMirror() {
        try {
            var v = global.localStorage.getItem(LS_KEY);
            return RENDERER_PATHS[v] ? v : DEFAULT_ID;
        } catch (e) { return DEFAULT_ID; }
    }
    function writeMirror(id) {
        try { global.localStorage.setItem(LS_KEY, id); } catch (e) { /* 隐私模式 */ }
    }
    function openStore() {
        return new Promise(function (resolve) {
            if (!global.indexedDB) { resolve(null); return; }
            var req;
            try { req = global.indexedDB.open(DB_NAME, 1); }
            catch (e) { resolve(null); return; }
            req.onupgradeneeded = function () {
                var db = req.result;
                if (db.objectStoreNames && !db.objectStoreNames.contains(DB_STORE)) {
                    db.createObjectStore(DB_STORE, { keyPath: 'key' });
                }
            };
            req.onsuccess = function () { resolve(req.result); };
            req.onerror = function () { resolve(null); };
            req.onblocked = function () { resolve(null); };
        });
    }
    function readFromDB() {
        return openStore().then(function (db) {
            if (!db) return null;
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction(DB_STORE, 'readonly');
                    var get = tx.objectStore(DB_STORE).get(DB_KEY);
                    get.onsuccess = function () { resolve(get.result ? get.result.value : null); };
                    get.onerror = function () { resolve(null); };
                } catch (e) { resolve(null); }
            });
        });
    }
    function writeToDB(id) {
        return openStore().then(function (db) {
            if (!db) return false;
            return new Promise(function (resolve) {
                try {
                    var tx = db.transaction(DB_STORE, 'readwrite');
                    tx.objectStore(DB_STORE).put({ key: DB_KEY, value: id });
                    tx.oncomplete = function () { resolve(true); };
                    tx.onerror = function () { resolve(false); };
                } catch (e) { resolve(false); }
            });
        });
    }

    /* 同步决定本页使用哪一组文件，再写入解析流（早于所有 defer 脚本） */
    var activeId = readMirror();
    var files = RENDERER_PATHS[activeId] || RENDERER_PATHS[DEFAULT_ID];
    for (var i = 0; i < files.length; i++) {
        global.document.write('<script src="' + files[i] + '"><' + '/script>');
    }

    global.MCRendererPaths = RENDERER_PATHS;
    global.MCRendererInfo = RENDERER_INFO;
    global.MCRendererCurrent = activeId;

    global.MCRenderer = {
        paths: RENDERER_PATHS,
        info: RENDERER_INFO,
        list: function () { return [RENDERER_INFO.webgl1, RENDERER_INFO.webgl2, RENDERER_INFO.webgpu]; },
        getActive: function () { return global.MCRendererCurrent || DEFAULT_ID; },
        getActiveSync: function () { return readMirror(); },
        read: function () { return readFromDB(); },
        /* 切换渲染器：写入 IndexedDB + 同步镜像，然后重载使新后端生效 */
        setActive: function (id) {
            if (!RENDERER_PATHS[id]) return Promise.resolve(false);
            writeMirror(id);
            global.MCRendererCurrent = id;
            return writeToDB(id).then(function () { return true; });
        },
        reload: function () {
            try { global.sessionStorage.setItem(RELOAD_FLAG, '1'); } catch (e) { /* 忽略 */ }
            global.location.reload();
        }
    };

    /* IndexedDB 是权威来源：若镜像丢失/被清空，以 IndexedDB 校正后重载一次 */
    try {
        readFromDB().then(function (dbValue) {
            if (dbValue && RENDERER_PATHS[dbValue] && dbValue !== readMirror()) {
                writeMirror(dbValue);
                var guard = null;
                try { guard = global.sessionStorage.getItem(RELOAD_FLAG); } catch (e) { guard = null; }
                if (!guard) {
                    try { global.sessionStorage.setItem(RELOAD_FLAG, '1'); } catch (e2) { /* 忽略 */ }
                    global.location.reload();
                }
            }
            if (!dbValue) writeToDB(readMirror());
        });
        try { global.sessionStorage.removeItem(RELOAD_FLAG); } catch (e3) { /* 忽略 */ }
    } catch (e4) { /* IndexedDB 不可用时以镜像为准 */ }
})(window);
