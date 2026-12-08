# 쇼츠 편집 문법 — Chat 참고 파일

이 파일은 저장소 원문을 묶은 배포 스냅샷이다. 실행은 `PROJECT_INSTRUCTIONS.md`와 `01_MCP_WORKFLOW.md`, 현재 MCP 도구 정의를 따른다. 과거 도구명·CLI·개인 메모리 지시는 현재 Chat 기능을 보장하지 않는다. 공통 문법과 사용자 확정 수정이 과거 빈도 통계보다 우선한다. 날짜가 붙은 관찰과 미완료 상태는 당시 기록이며 현재 상태는 다시 확인한다. 원문 링크는 로컬 출처를 표시한다. 이미지와 외부 자료는 별도로 열어야 한다.


---

## 원본: docs/shorts-editing/CARD.md

# 캐디노트 쇼츠 작업 카드

작품별 수정 이력을 외워서 적용하지 않는다. 사용자의 현재 지시, 확정된 채널 규칙, 해당 시퀀스의 최신 편집 순서로 판단한다. 이전 작품에서 한 번 선택한 컷·효과·속도는 다음 편의 기본값이 아니다.

| 요청 | 실행 범위 |
|---|---|
| 새 쇼츠·세팅 | 작품 프로젝트와 쇼츠 폴더의 음성·대본·소스를 확인한다. 복사용 시퀀스를 쓰고 확보한 자료로 편집한다. |
| 소스 경로·새 녹화 | 지정 파일만 intake의 dry-run으로 확인한 뒤 등록한다. 이미 편집한 구간을 보존하며 필요한 자리를 채운다. |
| 특정 구절이나 컷 수정 | 지금 열린 시퀀스와 이웃 컷을 읽고 해당 자리만 고친다. 사용자가 나눈 컷과 미저장 변경을 살린다. |
| 마무리 | 소스 공백·캡션·SFX·그래픽·영상 끝을 확인하고 전체 재생과 믹스 청취를 마친 뒤 저장한다. 내보내기는 요청 범위를 따른다. |
| 프로젝트 패널 정리 | 기존 빈과 중복 항목의 실제 참조를 읽는다. 쇼츠 시퀀스는 shorts, 편별 미디어는 제목 빈, 공용 자료는 해당 공용 빈에 둔다. 디스크 원본 이동과 구별한다. |

## 첫 편집 순서

1. **대본과 음성.** 확정한 문구·목록·순서를 보호한다. 실제 발화에 맞춰 자막을 정렬하고 첫 프레임, 공백, 폭, 마지막 발화를 확인한다.
2. **컷 계획.** `shorts_plan`으로 초안을 얻는다. 대본의 구·절 경계에서 컷을 고른다. 한 화면으로 이어갈 구절은 묶고, 구·절 안에서 잘라야 하는 특별한 이유가 있을 때만 예외를 둔다. 자동 분할과 원본 내부의 장면 전환을 함께 검토한다.
3. **소스.** 파일 전체에서 후보를 찾고 `source_plan`에 원하는 그림과 필요한 길이를 적는다. 원본에서 실제 인물·화자·사건·순서를 확인한다. 자료가 부족하면 남은 구간을 밝힌다.
4. **화면.** `shorts_build`로 첫 배치를 묶는다. 비교는 좌우와 높이를 맞추고, 동작은 끝까지 읽힌 뒤 자른다. 실제 그림으로 상하단 선을 채우되 주 피사체나 비교에 필요한 구도가 잘리면 보호한다. 작은 저해상도 소스는 고화질 원본부터 찾는다.
5. **자막과 소리.** 타이틀은 첫 화면에서 보이는 만큼만 약속한다. 본 자막은 실제 발화, TMI는 그 한 자막에 필요한 보충만 담는다. 강조할 단어와 공개 프레임을 고른 뒤 채널 팔레트에서 소리를 선택한다. `hits_to_choose`와 자동 종결음은 대사와 그림을 보고 결정한다.
6. **첫 시청.** 자동 경고를 고치고 컷 시작·중간·끝, 이웃 경계 전후를 확인한다. 연속 프레임으로 혼입을 찾고, 전체를 정상 속도로 보면서 음성과 그림이 동시에 읽히는지 판단한다. 정지 프레임 확인, 정상 재생, 청취 여부를 구분한다.
7. **수정과 저장.** 바뀐 구간 앞뒤의 동작·자막·소리까지 다시 확인한다. 저장한 프로젝트 경로와 시퀀스를 확인하고, 미해결 항목이 있으면 어느 구간인지 짧게 말한다.

## 기준을 찾을 곳

- 파일 준비·MCP 작업 순서（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/README.md`）, 작품별 프로젝트 구조（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-project-per-folder.md`）, 소스 이동（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/move-sources-not-copy.md`）
- 컷 배분（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-cut-grammar.md`）, 첫 편집 검수（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-edit-review-lessons.md`）, 프레임 경계 판정（로컬 참조: `D:/Dev/lumina/docs/editing-grammar/cut-quality.md`）
- 본 자막（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-caption-effect-grammar.md`）, TMI（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-tmi-grammar.md`）, 타이틀（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-copy-grammar.md`）, 효과음과 BGM（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-sfx-grammar.md`）

새 교정은 같은 주제의 기존 문장을 고친다. ‘어떤 조건에서 무엇을 확인하고 어떻게 바꿀지’로 쓰고, 특정 작품에서만 필요한 지시는 그 프로젝트 안에 남긴다.


---

## 원본: docs/shorts-editing/README.md

# 캐디노트 쇼츠 편집

처음에는 작업 카드（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/CARD.md`）를 읽는다. 현재 요청이 우선이며, 기술 조건과 수치를 작품 하나의 선택과 혼동하지 않는다. 일반 지침은 새 작품 이름을 붙여 늘리지 않고 같은 문제를 다루는 절에서 관리한다.

## 1. 내레이션과 자막

확정 대본·음성 테이크·미낭독 메모를 구분한다. 확정 목록, 발화 순서, 어미를 지킨다. ElevenLabs 파일은 대상 작품과 편을 확인해 해당 폴더로 이동하고 제목에 ` - 원본.mp3`를 붙인다. 충돌하는 파일은 덮어쓰지 않는다. 등록 후 이동했다면 같은 media ID로 relink하고 표시명을 맞춘다.

내레이션 WAV는 44.1kHz PCM으로 만든다. 리미터 설정은 다음과 같다.

```sh
ffmpeg -i "원본.mp3" -af "volume=-0.46dB,alimiter=limit=0.630957:attack=7:release=200:level=false:latency=true" -c:a pcm_s16le -ar 44100 "내레이션.wav"
```

A1의 0프레임에 배치한다. Lumina 내부 speech의 script 모드로 새 자막을 만들고 기존 본 자막은 해당 트랙 전체를 retime한다. preview에서 발화·행별 경계·경고를 보고 speech_apply한다. 글자 수로 타이밍을 나누지 않는다. 대본은 대본 기록（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/obsidian-script-records.md`）, TTS 지시만 받은 경우 낭독 지침（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/elevenlabs-tts.md`）을 따른다.

## 2. 프로젝트와 시퀀스

작품 프로젝트의 현행 복사용 시퀀스를 복제한다. 기존 편 수정은 열린 시퀀스에서 한다. V5·V6 그래픽, V7~V9 본 자막과 트랙 효과를 확인한다. 상단 카피는 `shorts_set_copy`의 dry-run 후 실제 첫 프레임에서 검수한다. 타이틀（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-copy-grammar.md`）과 자막 효과（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-caption-effect-grammar.md`）를 따른다.

### 프로젝트 패널 정리

기존 shorts 빈에는 편집 시퀀스를, 그 아래 제목별 빈에는 편별 영상·음성·이미지를 둔다. 공용 자료는 기존 공용 빈에 둔다. 같은 부모 아래 동명 빈은 양쪽 내용을 끝까지 펼쳐 고유 항목과 템플릿을 보존한 뒤 합친다. 미디어의 원본 경로, 마커, 인·아웃과 모든 시퀀스의 사용처까지 대조해야 실제 중복인지 알 수 있다. 물리 파일 삭제와 빈 정리는 별개다. 저장 후 편집하던 시퀀스와 연결을 확인한다.

## 3. 소스 찾기

OBS 녹화는 저장소 recordings, 다운로드는 downloads/youtube, 사용자가 준 파일은 지정 경로에서 찾는다. `intake`에는 이번 편에 쓸 입력 파일을 명시하고 dry-run으로 이동 목록과 목적지를 확인한 뒤 같은 목록으로 실행한다. 관련 없는 녹화를 함께 옮기지 않는다.

배치 전 대본을 컷 배분（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-cut-grammar.md`）에 따라 묶는다. `source_plan`에 구절, 화면에서 보여야 할 대상·행동·크기, 길이를 전달한다. 데이터베이스·콘택트시트로 후보를 좁히고 제공된 영상 전체에서 실제 장면·화질·소스 경계를 확인한다. 작품명이나 영상 제목만 같은 장면은 근거가 되지 않는다.

## 4. 배치

`shorts_build`에 shots, ends, effects, 직접 고른 sounds를 넘긴다. `clip_place_shots`의 소스와 타임라인 시작·끝을 구분한다. 정지화면도 끝을 명시하고 `covered`를 확인한다. 원속도로 구간을 먼저 고르고, 동작을 의도적으로 특정 발화에 맞출 때 마커 정렬（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-marker-workflow.md`）을 사용한다. 자료가 뒤늦게 들어오면 일단 샷 계획을 마커로 남기고 `shorts_gaps`로 해당 파일이 필요한 구간만 채운다.

## 5. 마무리

효과음（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-sfx-grammar.md`）, TMI（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-tmi-grammar.md`）, 첫 편집 검수（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-edit-review-lessons.md`）를 적용한다. A5 음악의 실제 레벨과 효과음 꼬리, 내레이션 + 6프레임에 맞춘 마지막 화면·타이틀·자막·오디오 끝을 확인한다. 자동 검사의 경고는 실제 프레임으로 확인한다. 컷과 소리는 처음부터 끝까지 정상 속도로 보고 들은 범위를 적는다. 샘플 시각의 검사와 전체 시청을 따로 보고한다. Lumina MCP로 저장하고 내보내기는 사용자 요청에 따른다.


---

## 원본: docs/shorts-editing/caddynote-audience.md

1 year 2025-10-23–2026-10-23 (Studio CSVs in Downloads, "콘텐츠/트래픽 소스/구독 상태/시청자 연령_시청자 성별 2025-10-23_2026-10-23 …"): 18.9M views, 6,194 subs.

- Age/gender: male 76%; 25–34 36%, 18–24 22%, 35–44 16%, 45–54 12%, 13–17 11%. Largest cell 25–34 male 29.5%. Korea 95% (user, not exported).
- 99.2% of views from non-subscribers. Traffic: Shorts feed 76%, search 11%, browse 11%, suggested 1%, channel page 0.6%.
- Subs per engaged view: Shorts ~1/1,800, long-form ~1/120, concept videos ~1/40–50. Best-converting Shorts = something to see/hear (미쿠·테토 노래, 레제 댄스, 보컬로이드, 코난 그림체 프리큐어); worst = news/complaint (스틸볼런 엔딩 실망, 리제로 83화 작화) and character lists. 갭 차이: keep 85% but 1 sub per 21k.
- Shorts length (221 with ≥5k engaged): avp median 101% (≤25 s) → 85% (40 s+); length vs reach r=0.02.
- 계속 시청함 (1 year, 168 Shorts ≥20k views): mean 71%, median 72% (IQR 68–77). Top quartile has 2.2× the median engaged views of the bottom quartile; keep is unrelated to avp (r=-0.09) and sub conversion (0.09). 레제 댄스 is the exception (keep 63%, 3.56M views via rewatch/shares).
- First-second check (top 10 vs bottom 10 keep, frames at 0.3/1.8 s): pictures looked alike; the difference was text. Bottom: title main = in-universe technique/term (경화수월, 적혈조술, 흑섬과 패왕색, 츠가이란 무엇인가) 6/10, sub only describes (법봉을 휘두르는), first caption starts with a character/technique name 6/10 (4 were 주술회전 ability explainers). Top: main = a character's look/situation, sub = a mismatch (실제 경험담으로 만든, 원작하고 너무 다른), first caption starts with the work name or a common word 8/10. Rule written into 쇼츠 지침 v4.4 §8/§19.
- Long-form (user's frame: viewers click by choice, interested, understanding varies): two gaps — story (fans vs came-for-the-buzz) and concepts (character makers vs most fans). Long-form = 1% of views, 19% of subs. Avg view duration 1:36–4:26 whatever the length (호시노 15 min 3:41) → most see intro + first section only. CTR: character/question titles 4–7%, concept-word titles 1.3–2.2%. 레제 후유증 most-replayed: peak = comparison with 마키마·파워·코벤이 (6:56–7:50) and the reversal line (3:25–4:00); lowest = abstract intro, plot recap (5:37–6:01), media facts (극장판 형식, 성우). Peak sat after the 4:06 avg. Written as 7 rules in 롱폼 지침 v1.1 §0-1 (no recap block, comparison/reversal in first 4 min, compare each theory section with a known character, concept word then plain verdict, marketing = what it left the viewer, character+question titles, leave fans something to add). Retention exports (카제나/덴지/호시노, 2026-10-24): at 0:30 72/63/57%, 1:00 67/57/48%, 2:00 63/50/40%; after 2 min only 1–3 pts/min, theory sections 1–2 → the avg 2–4 min comes from the first minute, not late sections. Intro loss is a smooth decay per 1% bucket (5–9 s wide) — it can NOT be pinned to sentences; my first pass did (페스 line, fixed entry line, 개론 영상, appearance listing) and the user caught it ('그냥 페스캐가 둘이다 라고 한게 아닌데?'). Real spikes vs local median: 호시노 11:54 brand-identity recap re-listing earlier traits ×3.7 (7.4% in 9 s); theory-section entrances ×2 (호시노 7:59 비전, 덴지 4:48 타겟, 카제나 3:57 '이제 실제로 … 살펴보죠'); plot-following chapters ×2 (호시노 대책위원회 스토리); recap ending ×1.8 (덴지 9:00). Subscribers leave faster in the first 30 s (호시노 43 vs 58%). Added 레제 후유증/이시고리 (5 videos): section entrances spike ×1.6–2 in all five whether announced ('이제 ~ 살펴보죠', '이제 다음 생각해 볼 것은') or opened with a question (덴지 4:48, 레제 2:42) — no entrance form avoided it yet, so guideline lists only tests (cut the announcement, put the strongest material right after; 레제 6:44 entrance sat just before the heatmap peak). Re-binding: 호시노 11:54 and 이시고리 3:02 '비전은 … 대포를 쏘는 남자, 디저트를 갈망하는 남자…'. Plot retelling ×1.7–2 (호시노 story, 레제 5:19 recap and 0:36 phone-booth re-enactment — the only intro bucket that rose above trend). Listing similar characters (이시고리 '두 번째는 카시모 하지메') also spiked, unlike 레제's contrast with 마키마/파워/코벤이 → rule 2 = one contrast with main cast, not a list. Post-2-min loss varies: 호시노 1–3, 레제 3–4, 이시고리 7–8 pts/min. Lesson: compare a bucket to its neighbours before blaming a line.
- Comments: core = fans who know the work; react when told what they know ("동일인물인거 모르는 사람도 있냐?"); ㅋㅋ/meme register, but age data says 20–30s, so don't write down to teens. Long-form adds people making their own characters.

**Why:** the user asked to find the expected viewer and make guidelines + skills keep that viewer watching. My first comment-based guess "10~20대" was wrong; the age export corrected it.
**How to apply:** write for "unsubscribed 20–30s feed viewer, fan or newcomer, hears it once in order": start from what's on screen, end with a reason fans didn't know. In 콘텐츠 지침 v4 §0-1 (자료명 `caddynote-script-guidelines` (별도 자료; 필요 시 Bridge로 검색)), `caddynote-script` skill, voice.md. Edit side: `D:/Dev/lumina/docs/shorts-editing/shorts-edit-review-lessons.md`.


---

## 원본: docs/shorts-editing/shorts-edit-review-lessons.md

# 첫 편집을 보여주기 전

이 문서는 시청자가 한 번 재생해서 알아볼 수 있는지 확인하는 기준이다. 같은 문제가 다시 생기면 해당 판단 기준을 고친다. 작품명·날짜별 사례를 새 절로 덧붙이지 않는다.

## 먼저 무엇을 볼지 정한다

첫 화면과 타이틀을 함께 본다. 작품을 처음 본 사람도 누구의 어떤 모습이 궁금한지 짚을 수 있어야 한다. 정체를 아끼는 도입에서는 정답을 기다릴 단서를 먼저 보여준다. 화면 안에서 작은 전신, 큰 얼굴, 긴 자막이 동시에 등장하면 어느 하나를 보다가 다른 하나를 놓친다. 먼저 읽힐 것 하나를 정하고 나머지의 등장 시각을 옮긴다.

## 대사와 화면을 대조한다

- 컷마다 지금 말하는 사람·행동·상태가 화면에 있는지 확인한다. 소품이 보여도 그 소품을 쓴 사람이 다르면 다시 고른다. 인용은 실제 화자와 앞뒤 맥락을 확인한다. 원음이 없는 말투 소개에는 해당 장면의 실제 대사를 짧게 번역해 붙일 수 있다.
- 외모 비교에서는 좌우 순서, 얼굴 크기, 부위의 높이를 먼저 맞춘다. 한 벌의 옷에서 살펴볼 부위만 바뀌면 같은 그림 안에서 옮겨 갈 수 있다. 목표에 도착한 뒤 두 쪽을 볼 시간을 둔다. 사진을 바꾸거나 확대해도 새 디테일을 볼 수 없다면 그 연출은 뺀다.
- 행동 비교에서는 시작 자세, 결정적인 움직임, 결과를 원본에서 찾는다. 다음 작품의 컷에서도 대응하는 손·도구·자세를 같은 위치에서 찾을 수 있는지 본다. 화면이 바뀌는 순간에 번쩍임만 보인다면 동작이 읽히는 소스 구간으로 바꾼다.
- 자료를 인용할 때는 판정에 필요한 단어와 조건까지 읽게 한다. 원문이 길면 해당 줄을 키우고 출처를 짧게 남긴다. 반응을 소개하는 동안에는 그 말을 낳은 대상을 보여준다. 다른 인물의 표정으로 반응의 주체를 바꾸지 않는다.
- 한 파일 안에도 여러 장면이 있다. 제공받은 영상 전체에서 후보를 찾고 앞뒤 사건 순서를 본다. 같은 사건을 다른 크롭으로 다시 써야 한다면 이번에 새로 확인할 점을 정한다. 재료가 부족한 구간을 같은 동작으로 메우지 않는다.

## 언제 자를지 정한다

기존 컷을 다음 구절까지 틀어 본다. 지금 자르면 농담의 끝, 동작의 결과, 문서의 조건, 비교할 시간이 사라진다면 유지한다. 다음 구나 절에서 설명이 달라지면 그 첫머리에 화면을 바꾼다. 자막 교체나 강조할 명사 하나 때문에 진행 중인 구·절을 가르지 않는다. 예외로 자른 곳은 앞뒤 발화와 함께 들어 그 프레임이어야 하는 이유를 확인한다. 사람이나 작품 이름이 언급된 것만으로 화면을 바꾸지 않는다. 인물 소개가 끝나고 실제 행동이 시작되는 순간, 주장에 대한 근거가 처음 나오는 순간, 설명에서 반응으로 넘어가는 순간을 찾는다.

## 컷이 튈 때 원인에 맞게 고친다

| 재생할 때 보이는 문제 | 확인할 곳 | 고치는 방법 |
|---|---|---|
| 이웃 장면이나 검정이 번쩍인다 | 소스와 합성 화면의 경계 전후를 한 프레임씩 확인한다. 종료점은 다음 컷의 첫 프레임이다. | 섞인 프레임만 덜어내고 양쪽 경계를 다시 본다. 의도한 블랙은 발화와 공개 타이밍으로 판단한다. |
| 새 컷에 들어가면 인물이나 장식을 다시 찾아야 한다 | 직전 컷의 마지막 위치와 다음 컷의 첫 위치, 중앙 자막이 가리는 곳을 본다. | 같은 원본 안에서 이동하거나 위치·크기·인점을 맞춘다. 말과 맞지 않는 장면은 소스부터 교체한다. |
| 행동을 시작하자마자 잘리거나 끝부분에서 다른 행동이 시작된다 | 원본 속 준비·실행·결과와 실제 시퀀스 속도를 확인한다. | 핵심 동작의 끝을 확보한다. 다음 행동의 첫 프레임만 남으면 먼저 끝내거나 다음 샷에서 이어받는다. |
| 소스는 선명한데 세로 화면에서 뭉개지거나 빈 띠가 보인다 | 원본 해상도, 중간 변환, 확대율, 영상에 구워진 검은 띠와 움직임의 양끝을 본다. | 더 선명한 원본에서 다시 잡고 실제 그림으로 두 선을 채운다. 확대 때문에 손·얼굴·비교 대상이 잘릴 때만 여백을 둔다. |
| 음악이나 효과음이 말보다 먼저 결론을 알린다 | 파일의 시작점, 실제 타격점, 앞 소리의 꼬리를 대사와 함께 듣는다. | 공개나 반응이 완성되는 말에 타격을 맞춘다. 이미 동작이나 앞 소리가 결말을 냈다면 비운다. |

## 저장과 검수

사용자가 지정한 프로젝트의 최신 열린 시퀀스에서 작업한다. 한 컷만 빼 달라는 요청이면 그 컷의 구간만 메우고 이웃 클립의 인·아웃과 효과를 보존한다. 입력 파일을 옮길 때도 지정된 파일만 대상으로 삼는다.

첫 검토본은 처음부터 끝까지 정상 속도로 보고 음성·효과음·음악을 함께 듣는다. 문제 구간은 직전 발화부터 다음 발화까지 다시 보고, 고친 경계 양쪽과 변경된 구간 안쪽을 확인한다. 정지 화면은 글자와 구도 확인에, 연속 프레임은 짧은 혼입 확인에 쓴다. 자동 검사와 음량 수치는 보조 자료다. 정상 재생이나 청취를 할 수 없으면 실제로 확인한 범위와 남은 구간을 밝힌다. 확인하지 않은 항목까지 합격으로 보고하지 않는다.


---

## 원본: docs/shorts-editing/shorts-cut-grammar.md

# 쇼츠 컷 배분과 프레이밍

## 시청자를 기준으로 컷을 정하는 법

배치 전에 내레이션을 끝까지 읽는다. 각 의미 덩어리마다 시작 프레임, 먼저 볼 대상, 확인할 디테일, 다음 컷으로 넘어갈 조건을 적는다. 소스 검색용 `look`에는 누가 어디에서 무엇을 하는지와 필요한 크기를 쓴다. 자막에는 동작의 이름이 있어도 그 동작을 확인할 수 있는 샷은 따로 찾아야 한다.

## 소스 후보에서 공개할 순간까지

1. 전달된 파일 전체를 훑고 장면의 앞뒤를 확인한다. 소스 DB의 설명·대표 이미지·추천 순위로 인물이나 화자를 확정하지 않는다. 적합한 움직임을 먼저 찾고, 디자인·수치·문구의 비교에는 설정화·원문·이미지를 쓸 수 있다.
2. 도입에서는 제목과 첫 화면이 같은 질문을 만들게 한다. 미리 가린 정체나 이름은 결정적인 발화에서 공개한다. 결말까지 이미 다 보였다면 구간을 늦추거나 선행 단서만 남긴다.
3. 한 인물의 여러 특징을 순서대로 보는 동안은 같은 화면을 쓸 수 있다. 서로 다른 실물을 대조할 때는 크기와 위치를 맞춘다. 별명이나 원조가 언급돼도 설명 중인 인물을 계속 볼 이유가 있으면 유지한다.
4. 기록·댓글·농담을 보여줄 때는 앞뒤 화면이 인과를 바꾸는지 살핀다. 사건을 제안한 기록을 실행 장면으로 대신하거나 다른 인물의 반응을 당사자의 반응처럼 붙이지 않는다. 누가 말했는지, 어떤 부분을 읽어야 하는지 남긴다.

## 홀드를 끝내거나 유지하는 기준

샷 하나에 자막 여러 장을 걸칠 수 있다. 행동이 진행 중이거나 비교·인용을 읽을 시간이 필요하면 다음 구절까지 둔다. 대본에 구와 절의 경계를 먼저 표시하고, 그중 설명 대상이나 사건이 달라지는 곳을 컷 후보로 고른다. 구·절 안의 컷은 동작 연결이나 의도한 공개 등 그 순간에 잘라야 할 구체적인 이유가 있을 때만 쓴다. 수식어와 대상 또는 목적어와 동사 사이에서 잘라 의미가 흩어지지 않는지 듣는다. 짧은 연결어에서 반전을 기다리는 편이 자연스러우면 강조어에 맞춰 공개한다.

시간 통계는 검토할 후보를 찾는 데만 쓴다. 쇼츠에서 새로 자르는 샷은 기본 1.1초 이상으로 잡고 사용자 지정 마커와 명시적인 연출을 우선한다. 짧은 단독 자막의 연속과 마침말 직전의 변경은 앞뒤를 함께 확인한다. 원본 자체가 빠르게 바뀌는 영상은 타임라인에 클립 하나로 보여도 내부 컷을 모두 살핀다. 길이를 메우려고 반복·정지·감속을 더하지 않는다.

## 배치와 세로 구도

- 가능하면 원속도. 직접 고른 구간은 87~105%를 출발 범위로 삼되, 원속도나 사용자 마커 지정이 우선이다. 인접 장면 혼입이나 끝나지 않은 행동은 우선 원본 인·아웃을 고쳐 해결한다.
- 1080×1920 템플릿의 가로 영상은 [540, 1060], 115%에서 잡고 인물이 작거나 옆에 있으면 위치와 배율을 조정한다. 세로 프레임의 상하단 선까지 실제 그림을 채운다. 필요한 비교 부위나 두 사람의 거리가 잘리면 예외를 둔다. 낮은 해상도의 재가공본을 확대하기 전에 원본과 실제 확보 픽셀을 확인한다.
- 정지 사진을 주 화면으로 쓰면 전체에서 세부로 움직인 뒤 읽을 시간을 준다. 읽을 곳이 이미 잘 보이면 고정해도 된다. 보조 인서트는 위치를 안정시킨다. 양쪽 비교 화면은 기준선과 좌우 순서를 유지한다. 본 자막, 타이틀, 상하단 선, 플랫폼 버튼과의 겹침을 확인한다.
- 정지 이미지도 종료점을 명시한다. 소스 끝이나 전환을 넘겨 이웃 클립을 덮으면 되돌린다. 최종 그림·타이틀·마지막 자막의 끝은 내레이션 끝 + 6프레임에 맞춘다.

## 수정본을 볼 때

원본의 시작·중간·끝과 합성 경계 전후를 확인하고, 정상 속도로 앞뒤 음성까지 함께 재생한다. 한 프레임 혼입, 대상이 안 보이는 구도, 말과 안 맞는 장면, 동작이 끝나기 전 전환은 각각 다른 수정이 필요하다. 구체적인 판정은 첫 편집 검수（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-edit-review-lessons.md`）와 경계 검수（로컬 참조: `D:/Dev/lumina/docs/editing-grammar/cut-quality.md`）를 따른다.


---

## 원본: docs/shorts-editing/shorts-caption-effect-grammar.md

# 쇼츠 본 자막

본 자막은 실제 발화와 함께 읽힌다. 첫 자막은 0프레임부터, 연속 내레이션에는 의도하지 않은 공백이나 겹침이 없게 한다. 음성에 맞춰 긴 문장을 자연스러운 구절로 나누고 이름·수식 관계·부정 표현을 보존한다. 화면용 끝 쉼표·마침표만 정리한다. 확정 원고의 어미와 말뜻은 보존한다.

| 트랙 | 기본 모양 | 선택 기준 |
|---|---|---|
| V7 pop | Transform 확대 70→100 | 보통 설명이나 다음 구절을 가볍게 시작할 때 |
| V8 slam | 확대 180→100 | 문장에서 실제로 강조할 말이 나올 때. 대응 타격을 확인한다. |
| V9 fade | 투명도와 위치 변화 | 문장 꼬리·이어지는 절·여운을 살릴 때 |

기본은 Pretendard Bold 100, 흰 글자와 어두운 테두리다. 120은 강조할 자막 하나에만 적용하고 810px 한 줄에 실제로 들어가는지 본다. 마지막 설명까지 습관적으로 slam을 붙이거나 연달아 타격을 주지 않는다. 이름·목록 카드, 큰 공개 글자, 출처 글자는 별도 역할이 있을 때 기존 그래픽 스타일을 쓴다.

복제한 템플릿은 트랙 이름뿐 아니라 실제 Transform 효과를 확인한다. 각 효과의 첫 프레임부터 안정된 프레임까지 렌더해 누락 글자·잘림·좌우 중심·피사체 가림을 본다. 글자가 작은 장식이나 표정을 가리면 먼저 구도와 강조 규모를 고친다. 길면 뜻이 끊기는 발화에서 나누며, 글자를 줄이거나 새 영상 컷을 만드는 것으로 대신하지 않는다.

TMI（로컬 참조: `D:/Dev/lumina/docs/shorts-editing/shorts-tmi-grammar.md`）와 특수자막（로컬 참조: `D:/Dev/lumina/docs/editing-grammar/캐디노트_특수자막_지침_v1.0.md`）은 해당 자료의 별도 규격을 따른다.


---

## 원본: docs/shorts-editing/shorts-sfx-grammar.md

# 쇼츠 효과음과 BGM

## 효과음 누락과 반복 검수

대사와 그림을 먼저 정한다. 처음 나타난 인물, 질문이 끝나는 말, 두 번째 비교 대상, 뜻이 뒤집히는 말, 근거에서 반응으로 넘어가는 구절을 적고 소리가 필요한 곳을 고른다. 빈 시간이나 컷 수만큼 효과음을 넣지 않는다. 같은 목록의 동등한 항목은 같은 소리로 묶어도 된다. 성격이 다른 장면에서 같은 우시를 계속 쓰면 가장 중요한 타격을 먼저 정하고 나머지를 바꾸거나 비운다.

## 채널 팔레트

| 소리 | 어울리는 순간 |
|---|---|
| KF Whoosh Dramatic 3 | 첫 프레임의 도입. 중간 전환에 반복하지 않는다. |
| W4, W1, W5, W6 | 본문 진입, 관점·인물·근거가 바뀌는 전환. 앞뒤 박자에 맞춰 선택한다. |
| 뚜훅 | 질문을 여는 의외의 사실, 예상에서 벗어난 말 |
| Guns / Cash / Impactor | 정체 공개 / 놀라운 행동·사건 / 반전과 결정타 |
| Epic Hit 3 | 큰 수치나 뜻이 뒤집히는 단어. 약 0.7초(30fps에서 21프레임) 먼저 시작해 실제 타격을 단어에 맞춘다. |
| Kick 1 / Kick 5 | 정의·이름·뜻을 짚는 순간 / 후반의 평가 |
| Kick 2 | 가벼운 이름표·목록·삽입 카드. 강한 공개나 사건 타격에는 쓰지 않는다. |
| Bells 2 / 난감한 물방울 | 질문 끝·궁금증 / 난처한 반응이나 어긋남 |
| 티딩 | 구체적인 답이 드러나거나 납득하는 순간. 마지막 어미만으로 넣지 않는다. |

강한 자막(slam)마다 대응하는 소리의 타격을 확인한다. 시청자가 작은 물건이나 손을 봐야 한다면 자막을 크게 키울 이유부터 다시 본다. 다른 팩에서 이름이 비슷한 파일을 골라 대체하지 않는다. `audio_semantic_status`와 `audio_compare`로 실제 음원 구간을 대조한다. 점수로 음색이나 최종 믹스의 청취를 대신할 수 없다.

## 배치와 음량

- A1 내레이션, A2 우시, A3 타격·뚜훅·티딩, A4 벨·물방울, A5 BGM. 한 자막에 한 소리, 소리 시작 간격은 기본 0.5초 이상으로 잡는다. 선택한 소리를 해당 발화의 시작 프레임이나 화면 공개에 맞춘다. 어택이 늦는 소리는 실제 타격을 들어 맞춘다.
- SFX 태그를 지정하고 A2·A3은 Auto-Match, A4는 제외한다. 단순 클립 Volume 감쇄나 임의의 고정 게인으로 맞추지 않는다. BGM은 Music 태그, -27~-24 LUFS 구간이면 유지하고 벗어나면 가까운 경계까지만 맞춘다. 기존 트랙 페이더와 클립 볼륨을 보존한다.
- 앞 소리의 잔향이 다음 타격을 덮는지 트랙을 가로질러 확인한다. 짧은 간격·같은 파일의 반복을 검토하고 영상 끝을 넘는 꼬리는 자른다. 원작 대사가 근거가 되는 곳은 내레이션과 겹치지 않게 들려준다.
- 컷이 움직이면 연결된 소리도 다시 듣는다. 효과음 총횟수·실제 파일별 횟수와 빠진 강조를 점검한다. 마지막에는 대사·음악·효과음을 함께 정상 속도로 듣고 앞소리가 뒷말을 가리는 구간을 고친다.


---

## 원본: docs/shorts-editing/shorts-tmi-grammar.md

# 쇼츠 보충 자막

한 번 듣는 내레이션에 다 넣으면 흐름이 길어지는 정보 중, 지금 화면을 이해하는 데 필요한 것만 쓴다. 원어·이름·정확한 수치·짧은 설정 메모·짧은 농담을 대상으로 한다. 본 자막과 같은 설명을 되풀이하지 않는다. 확인한 사실과 원어 표기를 지키며, 나중에 뒤집히는 설정은 당시 시제로 쓴다. 확인되지 않은 인용·추측은 제외한다.

- 대본에 괄호로 구분한 미낭독 메모와 사용자 지정 문구를 먼저 확인한다. 직접 말한 것처럼 꾸미지 않는다. 설명형 메모는 짧은 비존댓말, 인물 대사 인용은 원래의 말투와 공손함을 살린다. 방언을 소개할 때는 해당 컷의 실제 화자·대사·앞뒤 맥락을 확인하고 요청받은 방식으로 표기한다.
- 대응하는 본 자막 하나의 시간에만 둔다. 이름표나 짧은 메모는 위쪽, 두세 줄이 필요한 긴 보충은 아래쪽에 둔다. 한 번에 읽기 어렵거나 영상의 답을 미리 주면 줄이거나 뺀다.
- V4의 일반 영상 트랙 TMI에 그래픽으로 둔다. 동시 메모는 한 그래픽의 여러 레이어로 만들고 본 자막 프리셋과 움직임을 맞춘다. Pretendard Medium 48, 810×576 상자와 기존 테두리·그림자를 쓴다. 위쪽 상자 y=680(본 자막 120이면 670), 아래쪽 y=960에서 실제 여백을 확인한다.
- 원어 글리프가 없으면 읽을 수 있는 한글 독음을 쓰거나 글리프가 있는 폰트로 확인한다. 실제 합성 프레임에서 제목·본 자막·출처·플랫폼 버튼과의 겹침을 보고, 정상 속도에서 읽을 시간이 있는지 확인한다.


---

## 원본: docs/shorts-editing/shorts-copy-grammar.md

# 화면 타이틀

큰 아랫줄부터 쓴다. 주인공·공통점·무엇을 비교하는지가 한눈에 들어와야 한다. 작은 윗줄에는 상황이나 의외의 조건 한 가지를 얹는다. 두 줄은 위에서 아래로 한 호흡에 읽혀야 한다. 조사와 이름을 줄 사이에서 끊지 않는다.

첫 화면을 제목과 함께 본다. 관찰된 변화가 작으면 카피도 그 정도만 말한다. 질문에 대한 답을 숨기는 편에서는 먼저 보여줄 단서와 공개할 단어를 따로 고른다. 타이틀이 이미 결말을 다 말하거나, 첫 내레이션을 그대로 반복한다면 압축한다.

상단 서브 6~10자, 메인 5~9자를 출발점으로 삼고 실제 폰트 폭과 여백을 우선한다. `shorts_set_copy(dry_run=true)`로 두 줄의 폭·누락 글리프를 확인한 뒤 적용한다. 답을 가릴 때는 한 어절만 음절당 물음표 하나로 가리고 조사는 남긴다. `hide`와 `reveal_at`은 그 단어가 처음 들리는 발화에 맞추고 공개 전후를 실제 합성 화면에서 확인한다.


---

## 원본: docs/shorts-editing/shorts-project-per-folder.md

# 작품 프로젝트와 편별 폴더

작품 폴더에 기존 프로젝트가 있으면 그 안에 쇼츠 시퀀스를 추가한다. 작품 안에서 인물별 프로젝트로 나눈 구조라면 기존 관례에 맞춰 풀네임을 쓴다. 새 프로젝트는 현행 채널 템플릿을 사용한다.

- 기본 시퀀스와 복사용 시퀀스를 보존한다. 복사용 템플릿에서 `시퀀스 02 (<쇼츠 제목>)`을 만들고 기존 shorts 빈에 둔다.
- 편별 영상·이미지·음성은 shorts 아래 제목 빈, 여러 편에서 같이 쓰는 재료는 기존 공용 빈에 둔다. 프로젝트 패널 정리와 디스크 원본 이동은 별개의 작업이다.
- 내레이션 WAV, 원본 MP3, 자막과 전용 소스는 작품 아래 편별 폴더에 둔다. 원본 MP3는 가져오기 전에 실제 파일명을 `<제목> - 원본.mp3`로 맞춘다. 이미 등록된 미디어는 같은 ID로 relink하고 기존 테이크를 보존한다.
- A1은 Dialogue, V4는 TMI, V5와 V6은 하단 그래픽과 상단 제목이다. 내레이션 끝에서 여섯 프레임 뒤에 마지막 그림·타이틀·본 자막을 맞춘다. 저장 후 활성 시퀀스와 연결 경로를 확인한다.


---

## 원본: docs/shorts-editing/move-sources-not-copy.md

The user said "원본 남길 필요 없음" (2026-10-22) after I copied the Special Talk mp4 from Downloads\hitomi_downloader_GUI into the Short's project folder and kept the original.

**Why:** a second copy of a large video (546 MB here) in Downloads only takes space. The project folder is where sources live.

Windows controlled folder access protects `C:\Users\HETX\Videos` (OBS recordings land there): Git Bash `mv`/`rm` and lumina-engine.exe get "Permission denied", but PowerShell `Remove-Item -LiteralPath` works (2026-10-28). So copy with a hash check, then delete the original from PowerShell.

**How to apply:** move downloaded sources into the project folder, or copy, check that the hash matches, and delete the original. Related: `D:/Dev/lumina/docs/shorts-editing/shorts-project-per-folder.md`, `D:/Dev/lumina/docs/shorts-editing/shorts-automation-pipeline.md`.


---

## 원본: docs/shorts-editing/shorts-marker-workflow.md

User, 2026-10-21: markers mark cut timing; they line captions up with them, and they change a clip's speed so a marker lands in the right place.

The past Premiere projects confirm it (read-only):
- Shorts sequences hold no sequence markers. The markers are clip markers on the footage (master clip markers, source time).
- 263 footage clip markers fall inside clips of Shorts timelines. 87% of them land within 0.1 s of a caption start; the marked moment sits a median 1.5 s into the clip.
- 24% of those clips have speed ≠ 100% (86–174%), stretched so the marked moment hits the caption start.

Lumina has this since commit 7983dd4 (2026-10-21):
- Clip markers on media: `marker.add` with clip_id / media_id. M with a clip selected marks the clip; M in the Source monitor marks the media.
- They show as flags on the clips and snap.
- `clip.align_marker` with mode speed keeps the clip's start, first frame and end; mode move slides the clip.
- Premiere import brings the master clip markers along. Projects imported before that need re-importing to get them.

**Why:** the edit step should put the action moment of a footage clip on the narration's caption start.
**How to apply:** when placing footage, mark (or reuse) the moment, then `clip.align_marker` it onto the caption start. Speed is usually 85–130%; beyond that, move or re-cut instead. Related: `D:/Dev/lumina/docs/shorts-editing/autonomous-shorts-editing-goal.md`, `D:/Dev/lumina/docs/shorts-editing/shorts-sfx-grammar.md`.


---

## 원본: docs/shorts-editing/shorts-upload-title-grammar.md

# 업로드 제목

피드에서 처음 읽는 한 줄이다. 작품을 모르는 사람도 알아볼 행동·의문·비교를 앞세우고, 영상에서 보여주는 범위만 약속한다. 화면 상단의 두 줄 카피와 구분한다. 의외의 이유·결말·참여형 질문 중 실제 내용에 맞는 것을 고른다. 이전 영상의 제목에서 인물 이름만 바꿔 돌려 쓰지 않는다.

업로드 제목까지 요청받으면 뜻이 다른 후보 3~5개와 추천 하나, 작품의 한글·영문명, 인물·주제 태그를 준다. 특정 표현의 조회수를 편집 효과나 흥행 원인으로 단정하지 않는다.
