#!/usr/bin/env python3
"""선데이프리다이빙 앱 — 버전 일치 확인 (v1.8.1)

index.html 이 요청하는 ?v= 값과 sw.js 의 VERSION 이 같은지 확인한다.
둘이 어긋나면 서비스워커가 index.html 이 요청하지 않는 주소를 미리 받아 두고,
실제 파일은 매번 네트워크로 나가 콜드 스타트가 느려진다 (v1.8.0 에서 실제로 발생).

사용:
    python3 tools/check-version.py          # 맞으면 0, 틀리면 1
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


def main():
    index = read("index.html")
    sw = read("sw.js")

    m = re.search(r'const\s+VERSION\s*=\s*"([^"]+)"', sw)
    if not m:
        print("sw.js 에서 VERSION 을 찾지 못했습니다.")
        return 1
    version = m.group(1)

    versions = sorted(set(re.findall(r"\?v=([0-9][0-9A-Za-z.\-]*)", index)))
    if not versions:
        print("index.html 에 ?v= 버전이 없습니다.")
        return 1

    if len(versions) > 1:
        print("index.html 안의 ?v= 값이 서로 다릅니다: " + ", ".join(versions))
        return 1

    if versions[0] != version:
        print("버전 불일치 — sw.js VERSION=%s, index.html ?v=%s" % (version, versions[0]))
        return 1

    # sw.js 안에 버전을 직접 적은 주소가 남아 있으면(asset() 를 거치지 않으면) 알려 준다.
    hard = re.findall(r'["\']\./[^"\']*\?v=', sw)
    if hard:
        print("sw.js 에 버전을 직접 적은 주소가 있습니다: " + ", ".join(hard))
        return 1

    # config.js 의 APP_VERSION 도 같이 맞춰 둔다(화면에 쓰이지 않아도 배포본 표시용).
    try:
        cfg = read("config.js")
        cm = re.search(r'APP_VERSION\s*:\s*"([^"]+)"', cfg)
        if cm and cm.group(1) != version:
            print("버전 불일치 — sw.js VERSION=%s, config.js APP_VERSION=%s" % (version, cm.group(1)))
            return 1
    except OSError:
        pass

    print("OK — sw.js VERSION 과 index.html ?v= 모두 " + version)
    return 0


if __name__ == "__main__":
    sys.exit(main())
