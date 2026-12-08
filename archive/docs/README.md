# archive/docs — 보존용 문서

`docs/`를 지침과 편집 문법 중심으로 가볍게 유지하려고 2026-12-08에 옮긴 자료다. 파일은 지우지 않았고 내용도 그대로다. 여기 있는 문서는 실행 규칙이 아니며, 근거를 다시 확인할 때만 연다.

| 옮긴 위치 | 원래 위치 | 무엇인가 |
|---|---|---|
| `chat-project/` | `docs/chat-project/` | 2026-10 Chat 프로젝트용 1세대 패키지. `docs/content-project/`가 대신한다. `05_REFERENCE_EVIDENCE.md`는 통합본 06 E로 이어졌다. |
| `editing-grammar/references/` | `docs/editing-grammar/references/` | 외부 영상 두 편의 연출 분석과 그 프레임 시트(`frames-*.jpg`, `motion-*.jpg`, 약 4MB) |
| `longform-editing/hoshino-audit/` | `docs/longform-editing/hoshino-audit/` | 호시노 롱폼 자막 1회 감사 기록(SRT, 비교 JSON) |
| `longform-editing/reference-benchmark/` | `docs/longform-editing/reference-benchmark/` | 네 편 벤치마크 추출 기록, 타임라인 CSV, 합성 화면 25개 표본 |
| `content-project/ORIGINALS_BACKUP.zip` | `docs/content-project/ORIGINALS_BACKUP.zip` | 통합본 1.4 원문 스냅샷. `docs/content-project/build_support.py`가 05/06을 재생성할 때 읽는 입력이다. |

## 남은 참조

`docs/`의 문서는 이 자료를 상대 경로(`../../archive/docs/...`)로 링크한다. `docs/content-project/06_EXAMPLES_REFERENCE.md`처럼 이미 만들어진 문서 안에는 당시 경로(`D:/Dev/lumina/docs/editing-grammar/references/...`)가 글자로 남아 있을 수 있다. 이 경우 이 표를 기준으로 현재 위치를 찾는다.

`editing-grammar/references/dugong-frieren-opening.md`가 가리키는 `dugong-evidence/*.jpg`는 원래부터 저장소에 넣지 않은 로컬 자료다(2026-10 판단). 그래서 저장소에서는 이미지 링크가 열리지 않는다. 이미지가 필요한 작업이면 사용자 PC에 남아 있는지 먼저 확인한다.

## 되돌리는 방법

파일 이동은 git 기록에 `R`(rename)로 남아 있다. 되돌릴 때는 `git mv`로 원래 경로에 옮기고, `docs/editing-grammar/README.md`·`docs/longform-editing/README.md`의 링크와 `docs/content-project/build_support.py`의 `BACKUP`·`REPO_INPUTS` 경로를 함께 되돌린다.
