/**
 * Courius - saved drafts
 *
 * Whole-script drafts live in IndexedDB, because they would quickly fill
 * localStorage. Every method rejects when the browser has no IndexedDB.
 */
'use strict';

const Drafts = (() => {
  let opening = null;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('no-idb')); return; }
      const req = indexedDB.open('writingtools_courius', 1);
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore('drafts', { keyPath: 'id' });
        store.createIndex('doc', 'docId');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    opening.catch(() => { opening = null; });
    return opening;
  }
  async function run(mode, work) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('drafts', mode);
      const req = work(tx.objectStore('drafts'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }
  const AUTO_KEEP = 30;
  return {
    async list(docId) {
      const all = await run('readonly', (s) => s.index('doc').getAll(docId));
      return (all || []).sort((a, b) => b.at - a.at);
    },
    get(id) { return run('readonly', (s) => s.get(id)); },
    async save(draft) {
      const item = Object.assign({ id: 'draft_' + Date.now() + '_' + Math.floor(Math.random() * 1e5), at: Date.now(), auto: false }, draft);
      await run('readwrite', (s) => s.put(item));
      if (item.auto) {
        const autos = (await this.list(item.docId)).filter((d) => d.auto);
        await Promise.all(autos.slice(AUTO_KEEP).map((d) => this.remove(d.id)));
      }
      return item;
    },
    // The hub's backup reads and restores every draft at once.
    all() { return run('readonly', (s) => s.getAll()); },
    async putAll(list) {
      const items = (Array.isArray(list) ? list : []).filter((d) => d && typeof d.id === 'string' && typeof d.docId === 'string');
      for (const item of items) await run('readwrite', (s) => s.put(item));
      return items.length;
    },
    remove(id) { return run('readwrite', (s) => s.delete(id)); },
    async removeForDoc(docId) {
      const all = await this.list(docId);
      await Promise.all(all.map((d) => this.remove(d.id)));
    }
  };
})();
