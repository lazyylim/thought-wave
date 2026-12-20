#!/bin/sh
# =====================================================================
#  웹에 배포하기 (GitHub Pages)
#  npm run deploy 로 실행한다.
#    1) npm run build  → dist/ 에 웹사이트 파일 + 사진 썸네일·자료 목록(days-data)
#    2) dist/ 내용만 저장소의 gh-pages 브랜치에 올린다 (코드가 있는 main 브랜치는 그대로)
#  GitHub 저장소 Settings → Pages 에서 Branch를 gh-pages 로 한 번만 정해 두면,
#  https://아이디.github.io/저장소이름/ 에서 바로 재생된다.
# =====================================================================
set -e
cd "$(dirname "$0")/.."

npm run build

REMOTE=$(git remote get-url origin)
NAME=$(git config user.name)
EMAIL=$(git config user.email)

cd dist
rm -rf .git
git init -q -b gh-pages
git config user.name "$NAME"
git config user.email "$EMAIL"
git add -A
git commit -q -m "배포 $(date '+%Y-%m-%d %H:%M')"
git push -f "$REMOTE" gh-pages
rm -rf .git
echo ""
echo "배포 완료 → 1~2분 뒤 GitHub Pages 주소에서 확인하세요."
