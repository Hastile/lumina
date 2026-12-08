# 짧은 수정용 MCP 흐름

자막·TMI·레이어 스타일처럼 범위가 분명한 수정은 전체 프로젝트/타임라인을 다시 읽지 않는다.

1. 작업 시작에 `ensure_editor(project_path)` 한 번. 대상 변경/연결 오류가 없으면 매 호출마다 반복하지 않는다.
2. `get_edit_context`를 clip_ids, track_ids, text_contains 또는 시간으로 좁힌다. 기본 응답은 문구·실제 적용 스타일·프레임 범위·동시 수정 감지용 revision이다. 필터를 생략하면 플레이헤드의 클립만 반환한다. 글자별 음성 정렬값은 포함하지 않는다.
3. `edit_batch` 한 번에 수정한다. 공통 설정은 operation.clip_ids로 반복 적용하고 서로 다른 문구는 operations에 나열한다. begin/commit을 붙이지 않는다. 응답의 readback으로 변경한 속성을 확인한다.
4. 스타일/배치 변경이면 해당 구간의 프레임만 확인하고 저장한다. 작은 글자 내부 획은 원본 해상도로 확인한다. 오디오나 컷을 안 바꾼 스타일 수정에서 전체 음량 분석·전체 컷 검사·영상 내보내기를 반복하지 않는다.

클립 ID 일부가 지워졌을 수 있으면 `get_edit_context(allow_missing=true)`로 남아 있는 클립과 `missing_clip_ids`를 한 번에 받는다. `locked`가 있는 트랙은 잠금 상태를 확인하고, `transform_scope: caption_track`이면 위치·크기·회전은 `caption_set_style`로 트랙 전체에 적용한다. `clip_place_shots`는 프로젝트에 이미 가져온 `media_id`만 쓸 때 일괄 편집에 넣을 수 있다. `path`나 `cut_id`로 가져오면서 배치하려면 단독으로 호출한다.

잠긴 트랙의 편집을 이미 요청받은 경우 `track.set(locked=false)`, 요청받은 편집, `track.set(locked=true)`를 같은 배치로 적용하면 성공했을 때 잠금이 복원되고, 실패하면 잠금과 편집이 함께 롤백된다.

`get_frame_strip`은 한 요청의 프레임을 한 번에 합성하고, 같은 시각은 한 번만 렌더한다. 시퀀스나 원본이 바뀌면 새로 렌더한다. 응답의 `_meta.lumina`에 호출 처리시간과 오류 코드가 나오며, 프레임 스트립에는 캐시 사용 여부도 표시된다. 제목은 `shorts_set_copy`로 한 번에 적용할 수 있고, 폭을 먼저 재려면 `dry_run=true`의 `fits`와 `problems`를 읽는다.

## 예: 원음 표기 5개의 테두리

조회:

```json
{"text_contains":"원음:","kind":"graphic"}
```

조회에서 받은 ID와 revision으로 `edit_batch` 호출:

```json
{
  "sequence_id":"조회한 시퀀스 ID",
  "expected_clips":{"클립1":"조회한 revision1","클립2":"조회한 revision2"},
  "operations":[{
    "command":"graphic_set_layer",
    "clip_ids":["클립1","클립2"],
    "params":{"stroke_width":3}
  }]
}
```

- `graphic.set_layer`와 MCP 이름 `graphic_set_layer` 모두 지원한다. params는 기존 단일 명령과 동일하다.
- 한 호출당 최대 100개 operation / 반복 전개 후 200개 명령. 모든 변경은 같은 시퀀스에서 한 GUI 패치·한 Undo로 처리한다. 실패하면 일부 변경도 남기지 않는다.
- nullable 스타일 값은 그대로 전달된다. 예: `shadow:null`, `background:null`.
- readback은 변경 클립의 최종 문구/스타일 최대 50개다. `affected_clip_ids`, `removed_clip_ids`, `readback_total`, `readback_truncated`를 함께 확인한다. 효과·음량·모션까지 필요하면 `get_edit_context(include=[...])`로 해당 ID만 조회한다.
- `expected_clips`는 대상 클립과 관련 트랙 스타일/잠금 상태를 검사한다. 플레이헤드나 다른 클립의 변경은 막지 않는다. `STALE_EDIT`이면 해당 ID만 다시 읽고 사용자 변경을 보존한다.
- 기존 트랜잭션 안에서 호출하면 그 트랜잭션에 속한다. 기본은 별도 begin/commit 없이 호출한다.
- 파일 이동/가져오기, 내보내기, 음량 분석 등 외부 작업은 batch에 포함하지 않는다. `describe_tools`의 `batchable`로 지원 여부를 확인한다.

## 참조 스타일

열린 참조 프로젝트는 `list_projects`의 key를 `get_edit_context(project_key=..., sequence_id=..., text_contains=...)`에 넘긴다. 활성 편집 탭을 바꾸거나 전체 문서를 덤프하지 않고 스타일을 읽는다. 전체 속성/음성 정렬이 정말 필요할 때만 기존 `get_clips(clip_ids=...)`를 사용한다.

## 작은 도구 목록

`LUMINA_TOOLS=editing`은 17개 도구를 노출한다. 일반 전체 목록은 호환성을 위해 유지한다.

- `describe_tools(query="graphic")`: 이름/설명/batch 지원 여부만 검색. 기본20개, limit/offset으로 페이지 이동.
- `describe_tools(names=["graphic_set_layer","caption_set"])`: 필요한 도구의 정확한 schema만 조회(최대8개).
- 숨겨진 기존 도구도 MCP 이름으로 호출할 수 있다. 클라이언트가 숨겨진 도구 직접 호출을 지원하지 않으면 필요한 도구/프로필을 `LUMINA_TOOLS`에 더한다. 로컬 편집 명령은 `edit_batch`에서 이름으로 실행할 수 있다.
- 도구 설정 변경은 재연결 후 적용된다. 새 엔진 명령을 포함한 이번 업데이트는 Lumina 엔진도 재시작해야 한다. 실행 중인 사용자 편집을 강제 종료하거나 자동 재전송하지 않는다.

## 검증과 비용

- 5개 공통 스타일 변경: begin + 5회 수정 + commit + 재조회 = 8회에서, 수정/readback 1회로 감소. 프레임 확인·저장 횟수는 동일하다.
- GUI 연결 상태/대상 확인은 한 번 받은 최신 project.list를 같은 호출 안에서 재사용한다. 매 편집의 최신 대상 검사는 유지한다.
- 프로젝트 open/new/activate/close의 MCP 응답에서 전체 document를 제외한다. 버전·경로·시퀀스 ID/이름은 반환한다.
- 2026-11-07 schema 직렬화 측정: all 186개/180,721문자, editing 17개/10,547문자(약94% 감소). 실제 체감 시간이나 토큰 과금의 보장값은 아니다.
- 회귀 테스트: `tests/test_edit_batch.py`, `tests/test_gui_client.py`, `tests/test_mcp_editing.py`. 기존 Session/Undo·프로젝트·글자/모션 테스트도 함께 실행한다.

검증 기록(2026-11-07): 관련118개 통과. 실제 빌드한 엔진을 별도 LUMINA_HOME에서 기동하고 MCP stdio → WebSocket → 일괄 수정 → Undo까지 확인했다. 설치용 엔진은 `engine/build/fast-editing/dist/lumina-engine/`. 추가로 실행한 기존 shorts_fx 테스트에서는 Windows의 SFX 파일명 기대값과 절대경로 반환값 불일치가1건 있었으며, 이 테스트/기능은 변경하지 않았다.

사용자 승인 후 설치본 `C:/Users/HETX/AppData/Local/Programs/Lumina/resources/engine`도 교체하고 재시작했다. 기존 엔진 백업은 같은 resources의 `engine-backup-20261107-012205`. 엣지러너2 프로젝트 저장version14682를 복원하고 새 MCP 연결에서 editing17개 도구 및 get_edit_context 응답을 확인했다(프로젝트 변경 없음). 기존 채팅의 오래된 MCP 프로세스/도구 카탈로그는 재연결 후 새 명령이 표시된다. 설치 엔진 SHA256: `E29D73ACD4EA2CE3A81C09042DAB53E5C02326522D86A300845E9073D0A4BD4E`.
