# 크랩 치이카와 — 자막·그래픽 레퍼런스 스터디

## 프로젝트
- `크랩 치이카와 자막·그래픽 모사.lumina` (5:09.709, 29.97fps)
- 00 원본: 제공된 로컬 원본. 01 전편 재현: 자막, 그래픽, 자료 컷 편집용. 02 전편 비교: 좌 원본 / 우 재현, 3840×1080.
- 원본 영상 픽셀을 재현 시퀀스에 재사용하지 않았다. 오디오는 제공받은 로컬 원본을 비교용으로 그대로 사용한다. 실제 청취 검수는 아직 하지 않았다.

## 재현 범위
- 원본 영상 0.25초 간격 프레임 분석을 기반으로 컷과 자막 타이밍을 근사했다. 프레임 단위 완전 일치는 아니다.
- 영상 자료 컷 97개, 편집 가능한 본문 자막 111개, 특수 자막 13개, 인터뷰 화자 카드 9개, 도식/헤드라인 그래픽 19개, 출처·로고 96개.
- 공개 공식 이미지 및 공개 예고편 미리보기 프레임, 공식 상품 사진·공개 기사·만화 자료를 사용했다. 실제 움직이는 원본 영상 대신 일부 저해상도 정지 프레임을 사용했다.
- 방송사 자체 취재 인터뷰, SNS 원본 수급 불가 부분, 자체 비닐하우스 도식 등은 별도 대체 이미지·구조 프로토타입으로 구현했다. 비교 학습용이며 배포본이 아니다.
- 핵심 학습 지점: 일반 내레이션 자막과 화자별 인용 자막의 구분, 특수 제목의 강조 위계, 출처 표시, 분할 레이아웃, 기사·자료 강조 및 인포그래픽의 단계적 전개.

## 자료 및 검증
- `source_manifest.json`: 공개 자료 URL과 로컬 파일, 115개 항목(미리보기/파생 자료 포함).
- `cue-ledger.csv`: 저장된 재현 시퀀스의 실제 트랙, 클립, 자막 타이밍 목록.
- `comparison-0.jpg` ~ `comparison-3.jpg`: 20개 지점 원본/재현 비교 스틸.
- `comparison-preview.jpg`: 실제 비교 시퀀스의 52.5초 프레임.
- `validation.json`: 미디어 누락 0, V1 컷 공백 1프레임 초과 0, 같은 트랙 중첩 0. 전체 영상 재생/청취는 미검수.

## 2차 정교화 (2027-01-02)
- 특수자막과 기사 제목의 실제 글리프 폭·높이 측정. 도입 12.746~17.251초 두 문구를 동일 서체로 통일하고, 원본 전환 약 15.215초에 정렬.
- 공식 홈페이지의 로고 없는 가로 키비주얼을 확보해 해당 도입 컷에 교체.
- Pretendard SemiBold 기본 자막, ONE Mobile POP 강조, 일본어·한자 Yu Gothic 및 UD Digi Kyokasho로 혼합 조판. 전체 사용 문자 글리프 누락 0. 원본 강조 폰트 정체는 확정되지 않았으며 대체 서체 자형 차이는 남아 있음.
- 네이티브 키프레임 190개, 애니메이션 적용 클립 48개. 기사 형광펜 5개는 실제 강조 글리프 영역을 완전히 덮도록 조정하고 첫 활성 프레임 전 완전 투명 처리. 글자별 영역 대조 및 프레임 비교 결과는 marker-coverage.jpg, marker-verification.json 참고.
- 몸 바뀜 화살표, 질문 자막의 순차 노출과 점멸, 인포그래픽 단계별 등장, 엔딩 링·색상·빛입자 등 독립 트랙으로 편집 가능.
- 비교 시퀀스 왼쪽 영상만 원본과 길이·프레임 수가 동일한 GOP 15 H.264 사본으로 바꿈. FFmpeg 전체 디코딩 오류 0, 실시간 GUI 재생 개선 여부는 사용자 확인 필요. 원본 시퀀스·원본 음성은 그대로.
- motion-compare-0.jpg ~ motion-compare-3.jpg는 54개 표본 비교(후속 소규모 수정은 intro-continuity.jpg 및 marker-coverage.jpg에 별도 반영). 전편 재생·청취 검수 및 원본 고유 글리프의 완전 일치는 미완료.

## 도입부 비디오 효과 스터디
- 원본 379f(12.646초) 플래시 컷, 381f 자막 시작, 약 403f(13.447초) 줌아웃 안정. 12개 프레임 비교: zoom-effect-comparison.jpg.
- 공개 키비주얼의 시작 약 180% 상대 확대에서 안정 스케일까지 실측 기반 키프레임을 넣고, Gaussian Blur와 Lumetri 노출, 별도 백색 플래시 워시를 독립 제어. 전용 방사형 모션블러 효과는 사용하지 않고 동일한 시각적 역할을 네이티브 효과 조합으로 근사함.
- zoom-fit.json에 원본 픽셀 비교로 추정한 상대 스케일·블러·노출 기록. 영상 자막과 광량 효과는 서로 독립 편집 가능.

- '=‘먼작귀’' 783f(26.126초) 등장, 787f 오버슈트, 795f 안정, 811f(27.060초) 종료. 별도 네이티브 그래픽에 2프레임 홀드·가로/세로 변형·위치·불투명도 키프레임을 분리. pop-effect-comparison.jpg 9개 표본 확인.

## 어원 그래픽: SVG 펜툴 스터디
- 원본 843~864f의 화살표 순차 그리기와 화살촉 형성을 확인. 닫힌 SVG 베지어 윤곽, 분홍색 채우기, 4px 짙은 외곽선을 Lumina의 네이티브 펜툴 레이어로 가져옴. 텍스트는 얇은 온글잎 손글씨 + 일본어 UD Digi Kyokasho, 동일 앵커의 흰색 외곽선/짙은 내부 스트로크를 사용.
- 치이사이와 아래 화살표가 서로 가리지 않도록 원본 영역에 맞춰 재배치. etymology-motion-comparison.jpg 10개 프레임 및 etymology-recreation.png 확인.
- MCP graphic_get_svg_path, graphic_add_svg_path, graphic_set_svg_path 추가. 기존 엔진 명령을 사용하므로 새 MCP 연결부터 호출 가능. 실제 stdio MCP 및 경로 변환/되돌리기 테스트 12개 통과.

- Etymology: all outer white outlines, all navy outlines, then all fills; adjusted each second line to a 3 px ink-to-ink gap before clip rotation. Existing timeline unaffected. New editable leading value and block-wide stroke rendering implemented in Lumina source.

- Panel lift line boil: author-post panel sources, four transparent ProRes clips at 30000/1001 with the existing Position/Scale keyframes retained. The final prototype uses 0.75 px RMS source displacement and measured 9–12-frame holds, not a repeated position shake. Native Turbulent Displace is implemented in the updated Lumina build for future non-baked edits.

## Git 배포 범위
편집 가능한 .lumina, 시간/자료 목록, 비교 검증 이미지, 참조 스틸과 PNG, 파생 효과 생성 스크립트를 포함한다. 제공된 원본 영상, 비교용 GOP 사본, 재생·미리보기 영상, 대형 파생 MOV, 백업 및 캐시는 제외한다. 로컬 원본 경로가 다른 컴퓨터에서는 미디어 재연결이 필요하다. 네 개의 `*_line_boil_soft.mov`는 포함된 패널 PNG와 `manga_line_boil.py`를 사용해 FFmpeg/Pillow/NumPy 환경에서 재생성할 수 있다.
