# Baekjoon Problem Manager

VS Code에서 백준 풀이 파일을 정리하고, 필요한 풀이를 Notion에 백업할 수 있는 확장입니다.

![screenshot](./asset/preview.PNG)


## 주요 기능

- 백준 문제를 **난이도별 폴더 구조**로 정리
- 백준 문제 번호로 기존 풀이 열기와 다시 풀기
- 문제 제목이나 난이도를 조회할 수 없어도 새 풀이 파일 생성
- 현재 에디터의 코드 내용을 **Notion에 전송**
- Python / C++ / Java / Javascript 등 주요 언어 지원
- 단축키로 빠르게 문제 풀이 백업

##  폴더 구조 예시

```
coding-challenges/
├── Bronze/
│   └── 5/
│       └── baekjoon_1000/
│           ├── solution1.py
│           └── solution2.py
└── Silver/
    └── 3/
        └── baekjoon_1002/
            ├── solution1.java
            └── solution2.js
```

## 단축키

| 동작 | 단축키 | 설명 |
|------|--------|------|
| 파이썬 풀이 열기 또는 만들기 | `Ctrl + Alt + P` | 백준 문제 번호를 입력하고 기존 풀이를 열거나 새 파일을 만듭니다. |
| Notion에 현재 풀이 백업 | `Ctrl + Alt + N` | 열려 있는 백준 풀이 파일을 Notion에 백업합니다. |


##  설정

확장 설정은 VS Code Settings에서 다음과 같이 구성되어 있습니다:

| 설정 키 | 설명 |
|---------|------|
| `baekjoon-manage.enableNotionFeature` | Notion 백업 명령과 단축키를 활성화합니다. |
| `baekjoon-manage.database_id` | Notion 데이터베이스 또는 데이터 소스 ID |
| `baekjoon-manage.manageTags` | 쉼표로 구분한 알고리즘 태그 목록입니다. |

## 사용법

1. VS Code에서 풀이를 저장할 작업 폴더를 엽니다.
2. `Ctrl + Alt + P`로 문제 번호를 입력합니다. 작업 폴더가 여러 개면 사용할 폴더를 먼저 선택합니다.
3. Notion을 사용하려면 원본 데이터베이스에 연동 권한을 부여한 뒤 명령 팔레트에서 `Baekjoon Manager: Notion 연결 및 속성 확인`을 실행합니다. 연동 토큰과 데이터베이스 ID 또는 데이터 소스 ID를 입력합니다. 데이터베이스 ID로 소스를 찾지 못하면 Notion의 ‘데이터 소스 관리’에서 해당 소스의 ID를 복사해 `Baekjoon Manager: Change Notion DatabaseID`에 입력합니다.
4. 풀이 파일을 연 상태에서 `Ctrl + Alt + N`을 누릅니다. 이미 백업한 파일에 다른 코드가 있거나 새 풀이 파일을 보내면 기존 문제 페이지에 추가됩니다. 같은 풀이는 건너뜁니다.

### solved.ac 난이도 조회

공식 난이도를 자동으로 채우려면 명령 팔레트에서 `Baekjoon Manager: solved.ac 인증 정보 설정`을 실행하고, [solved.ac 개발자 콘솔](https://backstage.solved.ac/developer/apps)에서 발급받은 클라이언트 ID와 시크릿을 입력하세요. VS Code의 비밀 저장소에 저장되며 같은 명령에서 변경하거나 삭제할 수 있습니다.

새 풀이의 제목과 난이도는 solved.ac API에서 조회합니다. 인증 정보가 있으면 입력한 번호로 상세 조회를 시도하고, 응답에 연결된 백준 문제 번호가 일치할 때만 결과를 사용합니다. 인증 정보가 없으면 외부 요청 없이 풀이 파일을 만듭니다.

난이도를 확인할 수 없으면 `Unclassified/baekjoon_<번호>/`에 저장하고, Notion에서 이 문제의 페이지를 새로 만들 때 공식 난이도 칸을 비워 둡니다. 제목도 확인할 수 없으면 풀이 파일의 주석에 문제 번호와 링크를 넣습니다.

### Notion 데이터 소스 속성

Notion 데이터 소스에는 제목 유형의 속성 하나와 아래 네 속성이 필요합니다. 제목 속성의 이름은 자유롭게 정할 수 있습니다.

| 속성 이름 | 유형 |
|---|---|
| `문제 번호` | 숫자 |
| `공식 난이도` | 선택 |
| `주관 난이도` | 선택 |
| `태그` | 다중 선택 |


##  기여하기

기능 제안, 버그 제보, 코드 개선 등 모든 기여를 환영합니다.  
Pull Request 또는 Issue로 자유롭게 참여해주세요!
