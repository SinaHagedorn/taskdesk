import { test } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { internalAddress } from './netaddr.ts';
import { checkCustomHost } from './speech/cloud.ts';

const internal = (list: string[]) => {
  for (const ip of list) assert.equal(internalAddress(ip), true, ip);
};
const external = (list: string[]) => {
  for (const ip of list) assert.equal(internalAddress(ip), false, ip);
};

test('IPv4 internal ranges', () => {
  internal(['0.0.0.0', '10.1.2.3', '100.64.0.5', '100.127.255.255', '127.0.0.1', '127.255.255.254', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.170', '192.168.1.1', '198.18.0.1', '198.19.255.255', '224.0.0.1', '255.255.255.255']); // private-scan: allow range edges, not real hosts
  external(['8.8.8.8', '1.1.1.1', '100.63.255.255', '100.128.0.0', '172.15.255.255', '172.32.0.0', '198.17.255.255', '198.20.0.0', '203.0.113.7', '198.51.100.20']); // private-scan: allow range edges, not real hosts
});

test('IPv4-mapped addresses in every spelling: hex groups, dotted, expanded, upper case, leading zeros', () => {
  internal(['::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:7f00:0001', '::FFFF:7F00:1', '0:0:0:0:0:ffff:7f00:1', '0000:0000:0000:0000:0000:ffff:7f00:0001', '::ffff:a9fe:a9fe', '::ffff:169.254.169.254', '::ffff:a00:1', '::ffff:c0a8:101', '::ffff:6440:5', '::ffff:0:0']);
  external(['::ffff:8.8.8.8', '::ffff:808:808', '::ffff:cb00:7107']);
});

test('IPv4-compatible (deprecated), IPv4-translated, NAT64, 6to4 and Teredo forms of internal addresses', () => {
  // ::a.b.c.d (IPv4-compatible): never a public address today.
  internal(['::127.0.0.1', '::7f00:1', '::a9fe:a9fe', '::8.8.8.8', '::1', '::']);
  // ::ffff:0:a.b.c.d (IPv4-translated).
  internal(['::ffff:0:127.0.0.1', '::ffff:0:7f00:1', '::ffff:0:a9fe:a9fe']);
  external(['::ffff:0:808:808']);
  // NAT64, well-known prefix: the internal IPv4 ranges; a local-use NAT64 prefix entirely.
  internal(['64:ff9b::127.0.0.1', '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '64:ff9b::a00:1', '64:ff9b::c0a8:1', '64:ff9b:1::808:808']);
  external(['64:ff9b::808:808', '64:ff9b::8.8.8.8']);
  // 6to4 with an internal IPv4 address inside; Teredo entirely.
  internal(['2002:7f00:1::', '2002:a9fe:a9fe::1', '2002:a00:1:1::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2']);
  external(['2002:808:808::1']);
});

test('IPv6 internal ranges and public IPv6', () => {
  internal(['::1', '0::1', '0:0:0:0:0:0:0:1', 'fd00::1', 'fc00::1', 'fe80::1', 'fec0::1', 'ff02::1']);
  external(['2a00:1450:4001::1', '2606:4700:4700::1111', '2a01:4f8::1']);
});

test('not an address at all is not internal (callers look host names up first)', () => {
  external(['', 'localhost', '[::1]', '127.0.0.1.example.com', '::ffff:7f00:1:2:3']);
});

test("a custom speech address written with any internal IP literal is refused on a shared server, also the URL parser's spellings", async () => {
  // The real lookup: an IP literal comes back as itself, so the check sees what the request would reach.
  const lookup = (h: string) => dns.lookup(h, { all: true });
  for (const host of ['[::ffff:127.0.0.1]', '[::ffff:7f00:1]', '[0:0:0:0:0:ffff:7f00:1]', '[::ffff:a9fe:a9fe]', '[::127.0.0.1]', '[64:ff9b::a9fe:a9fe]', '[::1]', '127.1', '0x7f.1', '2130706433', '0177.0.0.1']) {
    await assert.rejects(checkCustomHost(`http://${host}:8000/v1/audio/transcriptions`, true, lookup), /public address/, host);
  }
});
