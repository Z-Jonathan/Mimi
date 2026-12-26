"""Downloads the raw 3D-LEX files that rebuild_3dlex.py needs, into data/raw/3dlex/raw/.

The archives add up to over 10 GB, so this reads only the wanted files out of them
with HTTP range requests (about 1 MB per sign).

    uv run fetch_3dlex_raw.py [SIGN ...]      default: the signs and their references
"""

import argparse
import struct
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor

import rebuild_3dlex

ARCHIVES = {  # OSF file ids, see data/LICENSES.md
    "Body Pose Data": "urj3h",
    "Handshape Data Part 1": "5wkdv",
    "Handshape Data Part 2": "xcwtv",
    "Handshape Data Part 3": "p69jy",
}
BIG = 0xFFFFFFFF


def read(url, first, last):
    request = urllib.request.Request(url, headers={"Range": f"bytes={first}-{last}"})
    with urllib.request.urlopen(request, timeout=60) as response:
        if response.status != 206:
            raise OSError("the server ignored the range request")
        return response.read(), response.geturl(), response.headers["Content-Range"]


def directory(osf_id):
    """(download url, {file name: (method, compressed size, offset)}) of a remote zip."""
    _, url, content_range = read(f"https://osf.io/download/{osf_id}/", 0, 3)
    size = int(content_range.split("/")[1])
    tail = read(url, max(size - 70000, 0), size - 1)[0]
    length, start = struct.unpack_from("<II", tail, tail.rfind(b"PK\5\6") + 12)
    if start == BIG:  # zip64
        length, start = struct.unpack_from("<QQ", tail, tail.rfind(b"PK\6\6") + 40)
    data = read(url, start, start + length - 1)[0]
    files, pos = {}, 0
    while data[pos : pos + 4] == b"PK\1\2":
        method = struct.unpack_from("<H", data, pos + 10)[0]
        packed, unpacked = struct.unpack_from("<II", data, pos + 20)
        name_size, extra_size, comment_size = struct.unpack_from("<HHH", data, pos + 28)
        offset = struct.unpack_from("<I", data, pos + 42)[0]
        name = data[pos + 46 : pos + 46 + name_size].decode()
        extra = data[pos + 46 + name_size : pos + 46 + name_size + extra_size]
        while len(extra) >= 4:
            tag, n = struct.unpack_from("<HH", extra)
            if tag == 1:  # zip64 sizes, present only for the fields that overflowed
                wide = list(struct.unpack_from(f"<{n // 8}Q", extra, 4))
                if unpacked == BIG:
                    wide.pop(0)
                packed = wide.pop(0) if packed == BIG else packed
                offset = wide.pop(0) if offset == BIG else offset
            extra = extra[4 + n :]
        files[name] = (method, packed, offset)
        pos += 46 + name_size + extra_size + comment_size
    return url, files


def extract(url, entry):
    method, packed, offset = entry
    names = struct.unpack_from("<HH", read(url, offset, offset + 29)[0], 26)
    start = offset + 30 + sum(names)
    data = read(url, start, start + packed - 1)[0]
    return zlib.decompress(data, -15) if method == 8 else data


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("signs", nargs="*", default=[*rebuild_3dlex.REFERENCES, "hello", "name", "me"])
    signs = parser.parse_args().signs
    with ThreadPoolExecutor(4) as pool:
        archives = dict(zip(ARCHIVES, pool.map(directory, ARCHIVES.values())))

        def fetch(job):
            sign, name = job
            path = rebuild_3dlex.RAW / sign / name
            if path.exists():
                return
            for part, (url, files) in archives.items():
                inside = f"ASL/{name}" if part == "Body Pose Data" else f"{part}/{sign}/{name}"
                if inside in files:
                    data = extract(url, files[inside])
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(data)
                    return
            raise SystemExit(f"3D-LEX has no {name} for {sign}")

        list(pool.map(fetch, [(s, n) for s in signs for n in rebuild_3dlex.raw_files(s)]))
    print(f"{len(signs)} signs are in {rebuild_3dlex.RAW}")


if __name__ == "__main__":
    main()
