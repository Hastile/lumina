# 실제 오디오 기반 효과음·BGM 비교

Lumina MCP의 `audio_semantic_status`, `audio_compare`는 Codex와 Claude가 공유한다.
GUI 연결이나 타임라인 변경 없이 실행되며 로컬 CLAP 모델에 **실제 디코딩된 음원**을 입력한다.
음원 파일명·폴더명은 모델에 전달하지 않는다. 외부 API 전송도 없다.

## 사용 순서

1. `audio_semantic_status`로 모델과 실행 환경을 확인한다.
2. 보유 팩/미디어에서 후보를 찾는다. `asset_motion_bro_catalog`로 팩 경로를 찾을 수 있다.
3. `audio_compare`에 절대 경로와 구간, **영문** 소리 묘사를 전달한다.
   한국어 편집 의도는 호출자가 영어로 구체화한다. 예: 금속성 타격, 짧은 상승음,
   보컬 없는 어두운 전자음악. 서로 다른 후보 설명도 함께 넣는다.
4. `rankings`에서 설명별 후보 순위를, `windows[].scores`에서 구간별 설명 순위를 본다.
   BGM은 도입·중간·후반을 따로 비교한다. 기본은 시작 10초이며 전체 음악 판단이 아니다.
5. 배치할 구간의 시작 타격·감쇠와 내레이션 겹침을 따로 검수한다.
   정상 속도 재생·청취하지 않았다면 청감 검수 완료라고 쓰지 않는다.

```json
{
  "windows": [
    {"path": "D:\\Sound\\candidate-a.wav", "start": 0, "duration": 5},
    {"path": "D:\\Sound\\candidate-b.mp3", "start": 30, "duration": 10}
  ],
  "descriptions": [
    "A short metallic impact with a ringing decay",
    "A soft airy whoosh transition",
    "Dark electronic background music without vocals"
  ]
}
```

## 결과의 의미와 제한

- CLAP은 소리와 문장의 의미 유사도를 비교한다. **자유로운 청취 설명 생성 모델이 아니다.**
- similarity는 코사인 유사도다. 확률·정확도·확신도로 바꾸지 않는다.
  가장 높은 설명도 틀릴 수 있다. 비슷한 점수면 판단을 유보하거나 후보를 확장한다.
- 무음에 가까운 구간은 `near_silence`, 읽지 못한 파일/범위는 `error`로 표시하며 순위에서 뺀다.
- 경로가 누락되거나 잘못된 후보가 섞여도 유효한 나머지 구간은 분석한다. `windows`와 `window_index`는 처음 요청의 순서를 유지한다.
- 악기·분위기·음색의 후보 선별에 활용한다. 정확한 가사, 저작권, 곡명, 믹싱 적합성을 보증하지 않는다.
- 한 번에 최대 16구간, 구간당 0.1~10초, 설명 32개. 짧은 파일은 실제 분석 길이를 반환한다.
- 기본 CPU 실행으로 편집 GPU 메모리를 점유하지 않는다. 모델은 최초 호출 때 로드하며
  이후 유지한다. 최대 128구간 임베딩을 메모리 캐시하며 파일 크기·수정 시각 변경 시 다시 분석한다.

## 설치/연결

분석 전용 환경은 `engine/analyzers/.venv`, 모델은 `engine/analyzers/models/clap`이다.
기존 분석기 환경에 torch/transformers/numpy가 필요하며 ffmpeg도 설치되어 있어야 한다.
모델 설치 명령(PowerShell, 저장소 루트):

```powershell
engine/analyzers/.venv/Scripts/python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('laion/clap-htsat-unfused', allow_patterns=['*.json','*.txt','*.safetensors','*.bin'], local_dir='engine/analyzers/models/clap')"
```

이번 구현은 소스 실행 MCP에 추가했다. 현재 Codex/Claude의 Lumina MCP를 재연결하면 목록에 나온다.
`LUMINA_TOOLS=all`은 자동 포함, 제한 프로필은 `editing,audio` 또는 `shorts,audio`로 지정한다.
숨겨진 도구도 `describe_tools`의 names로 스키마를 조회하고 호출할 수 있다.
Lumina GUI 재설치는 필요 없다. 별도 GPT Bridge 서버의 배포/재연결 여부는 독립적으로 확인해야 한다.

모델: https://huggingface.co/laion/clap-htsat-unfused (Apache-2.0).
