#!/bin/bash
set -eu
cd -- "$(dirname -- "$0")"

python_path="$(command -v python3 || true)"
if [[ -z "$python_path" ]] || { [[ "$python_path" == /usr/bin/python3 ]] && ! /usr/bin/xcode-select -p >/dev/null 2>&1; }; then
    printf '没有找到可用的 Python 3。请安装 Python 3 后再双击 start.command。\n' >&2
    exit 1
fi

if [[ ! -f dist/index.html ]]; then
    if ! command -v npm >/dev/null 2>&1; then
        printf '缺少 dist/ 构建，且没有找到 npm。请安装 Node.js 20.19+ 后重试，或下载 Release 中的预构建包。\n' >&2
        exit 1
    fi
    printf '首次运行：正在安装依赖并构建，可能需要几分钟……\n'
    if [[ ! -d node_modules ]]; then
        npm ci
    fi
    npm run build
fi

exec "$python_path" scripts/serve.py --open
