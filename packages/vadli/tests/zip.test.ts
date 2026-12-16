import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { crc32, makeZip, uniqueNames } from '../src/zip'

const bytes = (s: string) => new TextEncoder().encode(s)

describe('zip', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('makes names unique and safe', () => {
    expect(uniqueNames(['a.jpg', 'a.jpg', 'b', 'b', '../x/y.jpg', '', '.hidden'])).toEqual([
      'a.jpg', 'a (2).jpg', 'b', 'b (2)', '.._x_y.jpg'.replace(/^\.+/, ''), 'file', 'hidden',
    ])
  })

  it('produces an archive that unzip accepts and extracts byte-for-byte', async () => {
    const files = [
      { name: 'one.txt', data: bytes('hello') },
      { name: 'one.txt', data: bytes('again') },
      { name: 'bin.bin', data: new Uint8Array([0, 1, 2, 255, 254]) },
      { name: 'ünï.txt', data: bytes('uni') },
    ]
    const buf = Buffer.from(await makeZip(files).arrayBuffer())
    const dir = mkdtempSync(join(tmpdir(), 'vadli-zip-'))
    writeFileSync(join(dir, 'a.zip'), buf)
    expect(execFileSync('unzip', ['-t', join(dir, 'a.zip')]).toString()).toContain('No errors detected')
    execFileSync('unzip', ['-q', join(dir, 'a.zip'), 'one.txt', 'one (2).txt', 'bin.bin', '-d', join(dir, 'out')])
    expect(readFileSync(join(dir, 'out', 'one.txt'), 'utf8')).toBe('hello')
    expect(readFileSync(join(dir, 'out', 'one (2).txt'), 'utf8')).toBe('again')
    expect([...readFileSync(join(dir, 'out', 'bin.bin'))]).toEqual([0, 1, 2, 255, 254])
    // macOS' Info-ZIP mangles non-ASCII names on extract, so check those with Python's reader (honours the UTF-8 flag).
    const py = 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.namelist());print(z.read(z.namelist()[-1]).decode())'
    const out = execFileSync('python3', ['-I', '-c', py, join(dir, 'a.zip')]).toString()
    expect(out).toContain("'ünï.txt'")
    expect(out).toContain('uni')
  })
})
