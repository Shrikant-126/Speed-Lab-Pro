import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFileStore } from '../src/store/file.js';

test('pruneScans keeps the newest N scans per page + device and never deletes scans used by a saved report', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'speedlab-prune-'));
  try {
    const store = createFileStore(dir);
    const rep = (i, url = 'https://example.com/', strategy = 'mobile') => ({ finalUrl: url, url, strategy, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(), scores: {}, metrics: {} });
    const ids = [];
    for (let i = 0; i < 8; i++) ids.push(await store.saveScan(rep(i), { userId: 'u1' }));
    await store.saveScan(rep(0, 'https://example.com/', 'desktop'), { userId: 'u1' });
    await store.saveScan(rep(0, 'https://example.com/other'), { userId: 'u1' });
    await store.saveScan(rep(0), { userId: 'u2' });
    await store.saveReportMeta({ userId: 'u1', scanId: ids[0], title: 'keep me' });

    const removed = await store.pruneScans({ userId: 'u1', finalUrl: 'https://example.com/', strategy: 'mobile', keep: 3 });
    assert.equal(removed, 4); // ids[1..4]; ids[0] is protected by the report, ids[5..7] are the newest 3
    const left = (await store.listScans({ userId: 'u1', limit: 100 })).rows;
    const mobileHome = left.filter((s) => s.final_url === 'https://example.com/' && s.strategy === 'mobile').map((s) => s.id).sort();
    assert.deepEqual(mobileHome, [ids[0], ids[5], ids[6], ids[7]].sort());
    assert.equal(left.length, 6); // + desktop + /other
    assert.equal((await store.listScans({ userId: 'u2' })).rows.length, 1);
    assert.equal((await readdir(path.join(dir, 'reports'))).length, 7);
    assert.equal(await store.pruneScans({ userId: 'u1', finalUrl: 'https://example.com/', strategy: 'mobile', keep: 0 }), 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
