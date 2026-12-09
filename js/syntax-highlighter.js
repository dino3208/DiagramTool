/**
 * Configurable Visual Studio Dark+ syntax highlighter and token classifier.
 * Supports built-in language/engine presets merged with JSON-defined prefix/suffix/pattern rules.
 */

import { TOKEN_GLOSSARY, HEADER_GLOSSARY } from './hover-glossary.js';

const PREPROCESSOR_RE = /^#(?:include|pragma|if|ifdef|ifndef|elif|else|endif|define|undef|error|warning|line)\b/;

const PRESETS = {
  'cpp-unreal': {
    legendLabels: {
      class: '클래스·구조체',
      enum: '인터페이스·Enum',
      func: '함수·RPC',
      prop: '변수·델리게이트',
      asset: '에셋·BP'
    },
    keywords: [
      'class', 'struct', 'union', 'enum', 'public', 'private', 'protected', 'virtual',
      'override', 'final', 'const', 'constexpr', 'consteval', 'constinit', 'noexcept', 'explicit', 'mutable', 'inline',
      'auto', 'decltype', 'using', 'namespace', 'typedef', 'friend', 'operator',
      'static_assert', 'thread_local', 'extern', 'volatile', 'sizeof', 'alignof',
      'static_cast', 'dynamic_cast', 'const_cast', 'reinterpret_cast',
      'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try', 'catch', 'throw',
      'co_await', 'co_return', 'co_yield',
      'void', 'bool', 'char', 'wchar_t', 'char8_t', 'char16_t', 'char32_t',
      'short', 'int', 'long', 'signed', 'unsigned', 'float', 'double',
      'size_t', 'ptrdiff_t', 'uintptr_t', 'intptr_t',
      'int8', 'int16', 'int32', 'int64', 'uint8', 'uint16', 'uint32', 'uint64',
      'TCHAR', 'ANSICHAR', 'WIDECHAR', 'UTF8CHAR', 'UTF16CHAR', 'UTF32CHAR',
      'SIZE_T', 'SSIZE_T', 'UPTRINT', 'PTRINT', 'TYPE_OF_NULLPTR',
      'static', 'return', 'true', 'false', 'nullptr', 'typename', 'template', 'Super', 'ThisClass'
    ],
    macros: [
      'UCLASS', 'UFUNCTION', 'UPROPERTY', 'USTRUCT', 'UENUM', 'UINTERFACE', 'UMETA', 'UPARAM',
      'GENERATED_BODY', 'GENERATED_USTRUCT_BODY',
      'DECLARE_DYNAMIC_MULTICAST_DELEGATE',
      'DECLARE_DYNAMIC_MULTICAST_DELEGATE_OneParam', 'DECLARE_DYNAMIC_MULTICAST_DELEGATE_TwoParams',
      'DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams', 'DECLARE_DYNAMIC_MULTICAST_DELEGATE_FourParams',
      'DECLARE_DYNAMIC_MULTICAST_DELEGATE_FiveParams', 'DECLARE_DYNAMIC_MULTICAST_DELEGATE_SixParams',
      'DECLARE_MULTICAST_DELEGATE', 'DECLARE_DYNAMIC_DELEGATE', 'DECLARE_DELEGATE', 'DECLARE_EVENT',
      'UE_LOG', 'UE_CLOG', 'UE_LOGFMT', 'LogTemp', 'DECLARE_LOG_CATEGORY_EXTERN', 'DEFINE_LOG_CATEGORY', 'DEFINE_LOG_CATEGORY_STATIC',
      'check', 'checkf', 'checkSlow', 'ensure', 'ensureMsgf', 'ensureAlways', 'ensureAlwaysMsgf',
      'verify', 'verifyf', 'checkNoEntry', 'unimplemented',
      'TEXT', 'LOCTEXT', 'NSLOCTEXT', 'ANSI_TO_TCHAR', 'TCHAR_TO_ANSI', 'TCHAR_TO_UTF8', 'UTF8_TO_TCHAR',
      'FORCEINLINE', 'FORCENOINLINE', 'PURE_VIRTUAL', 'UE_DEPRECATED',
      'UE_ARRAY_COUNT', 'ARRAY_COUNT', 'OFFSET_OF', 'STRUCT_OFFSET', 'LIKELY', 'UNLIKELY', 'CA_ASSUME',
      'PRAGMA_DISABLE_DEPRECATION_WARNINGS', 'PRAGMA_ENABLE_DEPRECATION_WARNINGS',
      'INDEX_NONE', 'MAX_uint8', 'MAX_int32', 'MAX_flt', 'KINDA_SMALL_NUMBER', 'SMALL_NUMBER', 'BIG_NUMBER', 'PI', 'HALF_PI',
      'DOREPLIFETIME', 'DOREPLIFETIME_CONDITION', 'DOREPLIFETIME_WITH_PARAMS_FAST',
      'COND_OwnerOnly', 'COND_SkipOwner', 'COND_InitialOnly', 'COND_SimulatedOnly',
      'REPNOTIFY_Always', 'REPNOTIFY_OnChanged',
      'TG_PrePhysics', 'TG_DuringPhysics', 'TG_PostPhysics',
      'ECR_Ignore', 'ECR_Overlap', 'ECR_Block',
      'UE_DECLARE_GAMEPLAY_TAG_EXTERN', 'UE_DEFINE_GAMEPLAY_TAG',
      '__LINE__', '__FILE__', '__FUNCTION__', 'defined',
      'IMPLEMENT_PRIMARY_GAME_MODULE', 'IMPLEMENT_MODULE',
      'WITH_EDITOR', 'WITH_SERVER_CODE', 'UE_BUILD_SHIPPING', 'UE_BUILD_DEVELOPMENT',
      'SCOPE_CYCLE_COUNTER', 'TRACE_CPUPROFILER_EVENT_SCOPE',
      'ATTRIBUTE_ACCESSORS', 'SLATE_BEGIN_ARGS', 'SLATE_END_ARGS', 'SLATE_ARGUMENT', 'SLATE_ATTRIBUTE',
      'ENUM_CLASS_FLAGS',
      'NM_DedicatedServer', 'NM_ListenServer', 'NM_Client', 'NM_Standalone',
      'ROLE_Authority', 'ROLE_AutonomousProxy', 'ROLE_SimulatedProxy'
    ],
    specifiers: [
      'Server', 'Client', 'NetMulticast', 'Reliable', 'Unreliable', 'WithValidation',
      'Replicated', 'ReplicatedUsing',
      'EditDefaultsOnly', 'EditAnywhere', 'EditInstanceOnly',
      'VisibleAnywhere', 'VisibleDefaultsOnly', 'VisibleInstanceOnly',
      'BlueprintCallable', 'BlueprintPure', 'BlueprintImplementableEvent', 'BlueprintNativeEvent',
      'BlueprintCosmetic', 'CallInEditor', 'SealedEvent', 'Exec',
      'BlueprintReadOnly', 'BlueprintReadWrite', 'BlueprintAssignable', 'BlueprintAuthorityOnly',
      'Category', 'Transient', 'DuplicateTransient', 'SaveGame', 'Instanced', 'Interp',
      'AllowPrivateAccess', 'BindWidget', 'BindWidgetOptional', 'EditCondition',
      'ClampMin', 'ClampMax', 'UIMin', 'UIMax',
      'Blueprintable', 'BlueprintType', 'NotBlueprintable', 'Abstract', 'MinimalAPI',
      'ClassGroup', 'HideCategories', 'ShowCategories', 'Config', 'DefaultToInstanced',
      'DisplayName', 'Hidden', 'Bitflags', 'Atomic'
    ],
    rules: {
      macro: {
        patterns: [
          '^DECLARE_(?:DYNAMIC_)?(?:MULTICAST_)?(?:SPARSE_)?(?:DELEGATE|EVENT)(?:_.*)?$',
          '^[A-Z][A-Z0-9_]*_API$',
          '^(?:ECC|COND|WITH|UE_BUILD|STAT|SCOPE)_[A-Za-z0-9_]+$'
        ]
      },
      class: { patterns: ['^[AUFT][A-Z][A-Za-z0-9_]*$'] },
      enum: { patterns: ['^[EI][A-Z][A-Za-z0-9_]*$'] },
      func: { prefixes: ['Auth_', 'Server_', 'Client_', 'Multicast_', 'OnRep_', 'Handle', 'Apply', 'Set', 'Get', 'Has', 'Is', 'Begin', 'End', 'Cancel', 'Update', 'Refresh', 'Create', 'Spawn', 'New'] },
      asset: { prefixes: ['BP_', 'WBP_', 'DA_', 'ABP_', 'AM_', 'MI_', 'IA_', 'IMC_', 'PPM_', 'MPC_'], suffixes: ['.h', '.cpp'] }
    }
  },
  'csharp-unity': {
    legendLabels: {
      class: '클래스·컴포넌트',
      enum: '인터페이스·Enum',
      func: '메서드·코루틴',
      prop: '프로퍼티·이벤트',
      asset: '프리팹·SO'
    },
    keywords: [
      'class', 'struct', 'interface', 'enum', 'public', 'private', 'protected', 'internal',
      'virtual', 'override', 'abstract', 'sealed', 'readonly', 'const', 'static', 'async', 'await',
      'void', 'bool', 'int', 'float', 'double', 'string', 'var', 'return', 'true', 'false', 'null'
    ],
    macros: ['SerializeField', 'Header', 'RequireComponent', 'CreateAssetMenu', 'Rpc', 'Command', 'ClientRpc'],
    specifiers: ['get', 'set', 'init', 'in', 'out', 'ref'],
    rules: {
      class: { suffixes: ['Manager', 'Controller', 'System', 'Component', 'Behaviour', 'Handler', 'Service'] },
      enum: { patterns: ['^I[A-Z][A-Za-z0-9_]*$', '^E[A-Z][A-Za-z0-9_]*$'], suffixes: ['State', 'Type', 'Mode'] },
      func: { prefixes: ['On', 'Handle', 'Cmd', 'Rpc', 'Try'], patterns: ['Async$'] },
      asset: { prefixes: ['SO_', 'PF_', 'UI_'], suffixes: ['.prefab', '.asset', '.cs'] }
    }
  },
  typescript: {
    legendLabels: {
      class: '클래스·서비스',
      enum: '타입·인터페이스',
      func: '함수·훅·핸들러',
      prop: '상태·필드·토큰',
      asset: '설정·모듈·파일'
    },
    keywords: [
      'export', 'import', 'from', 'default', 'class', 'interface', 'type', 'enum',
      'const', 'let', 'function', 'async', 'await', 'return', 'extends', 'implements',
      'public', 'private', 'protected', 'readonly', 'void', 'boolean', 'number', 'string',
      'Promise', 'Record', 'Partial', 'true', 'false', 'null', 'undefined'
    ],
    macros: ['Injectable', 'Controller', 'Module', 'Get', 'Post', 'Put', 'Delete', 'Patch'],
    specifiers: [],
    rules: {
      class: { suffixes: ['Service', 'Controller', 'Repository', 'Provider', 'Store', 'Client', 'Manager', 'Module'] },
      enum: { patterns: ['^I[A-Z][A-Za-z0-9_]*$'], suffixes: ['Props', 'Dto', 'Schema', 'Config', 'Type', 'Enum', 'Interface'] },
      func: { prefixes: ['use', 'handle', 'fetch', 'create', 'update', 'delete', 'parse', 'validate', 'on', 'get', 'set'] },
      asset: { suffixes: ['.ts', '.tsx', '.js', '.jsx', '.json', '.yaml', '.sql'] }
    }
  },
  python: {
    legendLabels: {
      class: '클래스·모델',
      enum: '프로토콜·Enum',
      func: '함수·엔드포인트',
      prop: '필드·설정',
      asset: '모듈·파일'
    },
    keywords: [
      'class', 'def', 'async', 'await', 'return', 'from', 'import', 'as', 'pass',
      'None', 'True', 'False', 'str', 'int', 'float', 'bool', 'list', 'dict', 'Optional', 'Union', 'Any'
    ],
    macros: ['dataclass', 'staticmethod', 'classmethod', 'property', 'router', 'app'],
    specifiers: ['self', 'cls'],
    rules: {
      class: { suffixes: ['Service', 'Repository', 'Router', 'Schema', 'Model', 'Pipeline', 'Worker', 'Agent'] },
      enum: { suffixes: ['Enum', 'Protocol', 'Type', 'Status'] },
      func: { prefixes: ['get_', 'create_', 'update_', 'delete_', 'handle_', 'run_', 'build_', 'validate_', 'on_'] },
      asset: { suffixes: ['.py', '.toml', '.yaml', '.yml', '.json'] }
    }
  },
  go: {
    legendLabels: {
      class: '구조체·서비스',
      enum: '인터페이스·타입',
      func: '함수·메서드',
      prop: '필드·채널',
      asset: '패키지·설정'
    },
    keywords: [
      'package', 'import', 'type', 'struct', 'interface', 'func', 'return', 'go', 'chan',
      'select', 'defer', 'var', 'const', 'string', 'int', 'int64', 'bool', 'error', 'nil', 'true', 'false', 'context'
    ],
    macros: [],
    specifiers: [],
    rules: {
      class: { suffixes: ['Service', 'Handler', 'Store', 'Repo', 'Client', 'Server', 'Config'] },
      enum: { suffixes: ['Interface', 'Reader', 'Writer', 'Type', 'Status'] },
      func: { prefixes: ['New', 'Handle', 'Serve', 'Run', 'Build', 'Parse', 'Validate'] },
      asset: { suffixes: ['.go', '.mod', '.yaml', '.json'] }
    }
  },
  rust: {
    legendLabels: {
      class: 'Struct·Impl',
      enum: 'Trait·Enum',
      func: '함수·메서드',
      prop: '필드·모듈',
      asset: '크레이트·파일'
    },
    keywords: [
      'pub', 'struct', 'enum', 'trait', 'impl', 'for', 'fn', 'async', 'await', 'let', 'mut',
      'const', 'use', 'mod', 'return', 'Self', 'self', 'Option', 'Result', 'Vec', 'String', 'bool', 'usize', 'u32', 'i32'
    ],
    macros: ['derive', 'tokio', 'async_trait', 'serde'],
    specifiers: [],
    rules: {
      class: { suffixes: ['Service', 'Engine', 'Builder', 'Manager', 'State', 'Context'] },
      enum: { suffixes: ['Error', 'Kind', 'Mode', 'Status', 'Trait'] },
      func: { prefixes: ['new', 'try_', 'into_', 'from_', 'handle_', 'run_', 'spawn_'] },
      asset: { suffixes: ['.rs', '.toml'] }
    }
  },
  generic: {
    legendLabels: {
      class: '클래스·모듈',
      enum: '타입·인터페이스',
      func: '함수·API',
      prop: '변수·이벤트',
      asset: '파일·리소스'
    },
    keywords: [
      'class', 'struct', 'interface', 'enum', 'type', 'function', 'def', 'fn', 'async', 'await',
      'public', 'private', 'protected', 'const', 'static', 'void', 'bool', 'boolean', 'string', 'int', 'float', 'return', 'true', 'false', 'null'
    ],
    macros: [],
    specifiers: [],
    rules: {
      class: { suffixes: ['Service', 'Controller', 'Manager', 'Component', 'Module', 'Store', 'Engine'] },
      enum: { patterns: ['^I[A-Z][A-Za-z0-9_]*$', '^E[A-Z][A-Za-z0-9_]*$'], suffixes: ['Type', 'Mode', 'State', 'Status', 'Interface'] },
      func: { prefixes: ['get', 'set', 'create', 'update', 'delete', 'handle', 'on', 'run', 'build'] },
      asset: { suffixes: ['.json', '.yaml', '.yml', '.xml', '.sql'] }
    }
  }
};

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function compileRuleMatcher(rule = {}) {
  const prefixes = Array.isArray(rule.prefixes) ? rule.prefixes : [];
  const suffixes = Array.isArray(rule.suffixes) ? rule.suffixes : [];
  const exact = new Set(Array.isArray(rule.exact) ? rule.exact : []);
  const regexes = (Array.isArray(rule.patterns) ? rule.patterns : [])
    .map((p) => {
      try { return new RegExp(p); } catch { return null; }
    })
    .filter(Boolean);

  return (token) => {
    if (!token) return false;
    if (exact.has(token)) return true;
    if (prefixes.some((p) => token.startsWith(p))) return true;
    if (suffixes.some((s) => token.endsWith(s))) return true;
    if (regexes.some((re) => re.test(token))) return true;
    return false;
  };
}

function mergeRuleDefs(base = {}, custom = {}) {
  return {
    prefixes: [...(base.prefixes || []), ...(custom.prefixes || [])],
    suffixes: [...(base.suffixes || []), ...(custom.suffixes || [])],
    exact: [...(base.exact || []), ...(custom.exact || [])],
    patterns: [...(base.patterns || []), ...(custom.patterns || [])]
  };
}

const UE_HEADER_FOLDER_DESC = {
  GameFramework: '언리얼 게임플레이 프레임워크(Actor, Pawn, Character, Controller, GameMode 등) 핵심 모듈 헤더입니다.',
  Components: '언리얼 액터/씬/콜리전/메시 컴포넌트 모듈 헤더입니다.',
  Camera: '언리얼 카메라·뷰 매니저·카메라 셰이크 모듈 헤더입니다.',
  Kismet: '블루프린트와 C++에서 공용으로 호출하는 정적 유틸리티(GameplayStatics, Math/SystemLibrary) 헤더입니다.',
  Blueprint: 'UMG UserWidget·블루프린트 런타임 유틸리티 모듈 헤더입니다.',
  BehaviorTree: '언리얼 AI BehaviorTree·Blackboard·Task/Service 모듈 헤더입니다.',
  Abilities: 'Gameplay Ability System(GAS) 어빌리티·태스크·이펙트 모듈 헤더입니다.',
  Net: '언리얼 네트워크 리플리케이션·RPC·연관성(Relevancy) 모듈 헤더입니다.',
  Engine: '언리얼 코어 엔진(World, Engine, Asset, DataTable, Timer 등) 모듈 헤더입니다.',
  Animation: '애니메이션 인스턴스·몽타주·블렌드스페이스·노티파이 모듈 헤더입니다.',
  Materials: '머티리얼·MID(Dynamic Material Instance)·파라미터 컬렉션 모듈 헤더입니다.',
  Niagara: 'Niagara GPU/CPU 파티클 VFX 시스템 모듈 헤더입니다.',
  Sound: '오디오·사운드 큐·메타사운드·감쇠(Attenuation) 모듈 헤더입니다.',
  Slate: '에디터/인게임 저수준 UI 프레임워크 Slate 모듈 헤더입니다.',
  Widgets: 'Slate/UMG 공용 위젯 레이아웃·컨트롤 헤더입니다.',
  PhysicsEngine: '물리 제약(Constraint)·피지컬 애셋·래디얼 포스 등 물리 엔진 모듈 헤더입니다.',
  Perception: 'AI 감각 인지(Sight, Hearing, Damage Sense) 모듈 헤더입니다.',
  Navigation: '내비게이션 메시(NavMesh)·경로 탐색(NavigationSystem) 모듈 헤더입니다.',
  Serialization: '바이너리/JSON/아카이브 직렬화 유틸리티 헤더입니다.',
  Misc: '경로(FPaths)·파일(FFileHelper)·GUID·설정 등 범용 코어 유틸리티 헤더입니다.',
  HAL: '스레드·파일시스템·플랫폼 추상화(Hardware Abstraction Layer) 헤더입니다.',
  Containers: 'TArray, TMap, TSet, TQueue 등 언리얼 코어 컨테이너 헤더입니다.',
  Math: 'FVector, FRotator, FQuat, FTransform, FMath 등 수학 라이브러리 헤더입니다.',
  UObject: 'UObject·리플렉션·GC·소프트 오브젝트 경로(SoftObjectPtr) 코어 헤더입니다.'
};

function inferHeaderHoverInfo(rawTok) {
  const isAngle = rawTok.startsWith('<') && rawTok.endsWith('>');
  const isQuote = rawTok.startsWith('"') && rawTok.endsWith('"');
  if (!isAngle && !isQuote) return null;

  const clean = rawTok.slice(1, -1).replace(/\\/g, '/').trim();
  if (!clean) return null;

  if (HEADER_GLOSSARY[rawTok]) {
    const g = HEADER_GLOSSARY[rawTok];
    return { title: rawTok, kind: g.kind, cls: 'vs-asset', desc: g.desc, clickable: false };
  }
  if (HEADER_GLOSSARY[clean]) {
    const g = HEADER_GLOSSARY[clean];
    return { title: clean, kind: g.kind, cls: 'vs-asset', desc: g.desc, clickable: false };
  }
  if (/\.generated\.h$/i.test(clean)) {
    return {
      title: clean,
      kind: 'UHT Generated Header',
      cls: 'vs-macro',
      desc: 'UHT(Unreal Header Tool)가 UCLASS/USTRUCT/UFUNCTION 리플렉션 코드를 자동 생성하는 헤더입니다. 반드시 해당 헤더의 마지막 #include에 위치해야 합니다.',
      clickable: false
    };
  }
  const slashIdx = clean.indexOf('/');
  if (slashIdx > 0) {
    const prefix = clean.slice(0, slashIdx);
    if (UE_HEADER_FOLDER_DESC[prefix]) {
      return {
        title: clean,
        kind: `UE ${prefix} Header`,
        cls: 'vs-asset',
        desc: UE_HEADER_FOLDER_DESC[prefix],
        clickable: false
      };
    }
  }
  if (isAngle) {
    return {
      title: rawTok,
      kind: 'C++ / System Header',
      cls: 'vs-asset',
      desc: 'C++ 표준 라이브러리 또는 시스템/외부 SDK 헤더 파일입니다.',
      clickable: false
    };
  }
  if (/\.(?:h|hpp|inl)$/i.test(clean)) {
    return {
      title: clean,
      kind: 'Header Include',
      cls: 'vs-asset',
      desc: '현재 소스 파일에서 선언·타입을 가져오기 위해 포함하는 헤더 파일입니다.',
      clickable: false
    };
  }
  return null;
}

function inferPatternHoverInfo(t, cls) {
  if (/^DECLARE_(?:DYNAMIC_)?(?:MULTICAST_)?(?:SPARSE_)?(?:DELEGATE|EVENT)/.test(t)) {
    const isDyn = t.includes('DYNAMIC_');
    const isMulti = t.includes('MULTICAST_') || t.includes('EVENT');
    const isRet = t.includes('_RetVal');
    const desc = `${isDyn ? '블루프린트 호환 ' : 'C++ 전용 '}${isMulti ? '다중 구독 ' : '단일 구독 '}${isRet ? '반환값 있는 ' : ''}언리얼 델리게이트/이벤트 매크로입니다.`;
    return { title: t, kind: 'UE Delegate Macro', cls: cls || 'vs-macro', desc, clickable: false };
  }
  if (/^[A-Z][A-Z0-9_]*_API$/.test(t)) {
    const modName = t.replace(/_API$/, '');
    return {
      title: t,
      kind: 'UE Module Export Macro',
      cls: cls || 'vs-macro',
      desc: `${modName} 모듈의 클래스·함수를 다른 모듈에서 링크할 수 있도록 DLL 내보내기/가져오기(DLLEXPORT/DLLIMPORT)를 지정합니다.`,
      clickable: false
    };
  }
  if (/^OnRep_[A-Za-z0-9_]+$/.test(t)) {
    return {
      title: t,
      kind: 'UE RepNotify Callback',
      cls: cls || 'vs-func',
      desc: 'ReplicatedUsing으로 지정된 네트워크 복제 프로퍼티 값이 클라이언트에 도착했을 때 자동 호출되는 OnRep 콜백 함수입니다.',
      clickable: false
    };
  }
  if (/^(Server|Client|Multicast)_[A-Za-z0-9_]+$/.test(t)) {
    const isImpl = t.endsWith('_Implementation');
    const isVal = t.endsWith('_Validate');
    const role = t.startsWith('Server_') ? 'Server RPC' : (t.startsWith('Client_') ? 'Client RPC' : 'NetMulticast RPC');
    const suffixDesc = isImpl
      ? '의 실제 C++ 본문 구현(_Implementation) 함수입니다.'
      : (isVal ? ' 실행 전 비정상 파라미터·치트 여부를 검증하는 _Validate 함수입니다.' : ' 네트워크 원격 호출 함수입니다.');
    return { title: t, kind: `UE ${role}`, cls: cls || 'vs-func', desc: `${role}${suffixDesc}`, clickable: false };
  }
  if (/^ECC_[A-Za-z0-9_]+$/.test(t)) {
    return {
      title: t,
      kind: 'UE Collision Channel',
      cls: cls || 'vs-macro',
      desc: '언리얼 물리/트레이스 충돌 판정에 사용하는 ECollisionChannel 채널 상수입니다.',
      clickable: false
    };
  }
  if (/^COND_[A-Za-z0-9_]+$/.test(t)) {
    return {
      title: t,
      kind: 'UE Replication Cond',
      cls: cls || 'vs-macro',
      desc: 'DOREPLIFETIME_CONDITION에서 프로퍼티 복제 대상 클라이언트를 필터링하는 ELifetimeCondition 조건입니다.',
      clickable: false
    };
  }
  if (/^(?:WITH|UE_BUILD)_[A-Z0-9_]+$/.test(t)) {
    return {
      title: t,
      kind: 'UE Build Macro',
      cls: cls || 'vs-macro',
      desc: '에디터·서버·Shipping 등 빌드 타깃/구성에 따라 코드를 조건부 컴파일하는 언리얼 빌드 매크로입니다.',
      clickable: false
    };
  }
  if (/^(?:STAT|SCOPE)_[A-Za-z0-9_]+$/.test(t)) {
    return {
      title: t,
      kind: 'UE Profiler Macro',
      cls: cls || 'vs-macro',
      desc: 'Unreal Stat / Insights 프로파일러에서 CPU 실행 시간·성능 지표를 계측하는 매크로입니다.',
      clickable: false
    };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*_Implementation$/.test(t)) {
    return {
      title: t,
      kind: 'UE Native/RPC Impl',
      cls: cls || 'vs-func',
      desc: 'BlueprintNativeEvent 또는 UFUNCTION RPC의 실제 C++ 구현 본문(_Implementation)입니다.',
      clickable: false
    };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*_Validate$/.test(t)) {
    return {
      title: t,
      kind: 'UE RPC Validation',
      cls: cls || 'vs-func',
      desc: 'WithValidation RPC가 실행되기 전에 호출되어 false 반환 시 클라이언트 연결을 차단하는 검증 함수입니다.',
      clickable: false
    };
  }
  return null;
}

export class SyntaxHighlighter {
  constructor(syntaxConfig = {}, symbols = {}) {
    const presetName = syntaxConfig.preset || 'generic';
    const preset = PRESETS[presetName] || PRESETS.generic;
    this.symbols = symbols || {};
    this.projectSymbolLookup = null;
    this.showLegend = syntaxConfig.showLegend !== false;
    this.legendLabels = {
      ...preset.legendLabels,
      ...(syntaxConfig.legendLabels || {})
    };

    const customRules = syntaxConfig.rules || {};
    this.keywords = new Set([...(preset.keywords || []), ...(customRules.kw?.exact || [])]);
    this.macros = new Set([...(preset.macros || []), ...(customRules.macro?.exact || [])]);
    this.specifiers = new Set(preset.specifiers || []);

    const ruleTypes = ['class', 'enum', 'func', 'prop', 'asset', 'macro', 'kw', 'num'];
    this.matchers = {};
    for (const t of ruleTypes) {
      this.matchers[t] = compileRuleMatcher(mergeRuleDefs(preset.rules?.[t], customRules[t]));
    }
  }

  setProjectSymbolLookup(fn) {
    this.projectSymbolLookup = typeof fn === 'function' ? fn : null;
  }

  getLegendItems() {
    return ['class', 'enum', 'func', 'prop', 'asset'].map((key) => ({
      key,
      label: this.legendLabels[key] || key
    }));
  }

  classifyCodeToken(rawText, symKey) {
    const sym = symKey ? this.symbols[symKey] : null;
    if (sym) {
      if (sym.tokenType) return 'vs-' + sym.tokenType;
      const k = sym.kind || '';
      if (/Interface|Enum|Trait|Protocol|Type/i.test(k)) return 'vs-enum';
      if (/Class|Actor|Component|Widget|Struct|Subsystem|DataAsset|Service|Controller|Model|Module/i.test(k)) return 'vs-class';
      if (/Function|RPC|Method|BlueprintCallable|BlueprintPure|Server|Private|Exec|Endpoint|Hook|Handler/i.test(k)) return 'vs-func';
      if (/Property|Bool|WeakPtr|Delegate|Field|Event|State/i.test(k)) return 'vs-prop';
      if (/Anim|Asset|Prefab|Config|File/i.test(k)) return 'vs-asset';
    }

    const t = String(rawText || '').trim();
    if (PREPROCESSOR_RE.test(t)) return 'vs-macro';
    if (/^[0-9~(+-]|^(F\d+|F|G)(\+|$)/.test(t) || this.matchers.num(t)) return 'vs-num';
    if (this.keywords.has(t) || this.matchers.kw(t)) return 'vs-kw';
    if (this.macros.has(t) || this.matchers.macro(t)) return 'vs-macro';
    if (this.matchers.asset(t)) return 'vs-asset';
    if (/\(\)$/.test(t) || this.matchers.func(t)) return 'vs-func';
    if (this.matchers.enum(t)) return 'vs-enum';
    if (this.matchers.class(t)) return 'vs-class';
    if (this.matchers.prop(t)) return 'vs-prop';
    if (/^[A-Z][A-Za-z0-9_]*$/.test(t) && t.length > 2) return 'vs-class';
    return 'vs-prop';
  }

  highlightSignature(sig) {
    if (!sig) return '';
    if (/[가-힣]/.test(sig) && !/[A-Za-z_]{2,}\s*\(/.test(sig) && !/^#(?:include|pragma|if|ifdef|ifndef|elif|else|endif|define)\b/.test(sig.trim())) {
      return escapeHtml(sig);
    }

    const isIncludeLine = /^\s*#include\b/.test(sig);
    const tokenRe = isIncludeLine
      ? /(\/\/[^\n]*|#include\b|<[A-Za-z0-9_./+-]+>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|-?\d+(?:\.\d+)?f?\b|[A-Za-z_][A-Za-z0-9_.]*)/g
      : /(\/\/[^\n]*|#(?:include|pragma|if|ifdef|ifndef|elif|else|endif|define|undef|error|warning|line)\b|#[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|-?\d+(?:\.\d+)?f?\b|[A-Za-z_][A-Za-z0-9_.]*)/g;
    let out = '';
    let last = 0;
    let m;

    while ((m = tokenRe.exec(sig)) !== null) {
      if (m.index > last) out += escapeHtml(sig.slice(last, m.index));
      const tok = m[0];
      const nextChar = sig[tokenRe.lastIndex] || '';
      let cls = 'vs-prop';

      if (PREPROCESSOR_RE.test(tok)) {
        cls = 'vs-macro';
      } else if (tok.startsWith('//') || tok.startsWith('#')) {
        cls = 'vs-comment';
      } else if (tok.startsWith('"') || tok.startsWith("'") || (isIncludeLine && tok.startsWith('<') && tok.endsWith('>'))) {
        cls = 'vs-asset';
      } else if (/^-?\d/.test(tok) || this.matchers.num(tok)) {
        cls = 'vs-num';
      } else if (this.macros.has(tok) || this.matchers.macro(tok)) {
        cls = 'vs-macro';
      } else if (this.keywords.has(tok) || this.matchers.kw(tok)) {
        cls = 'vs-kw';
      } else if (this.specifiers.has(tok)) {
        cls = 'vs-prop';
      } else if (this.symbols[tok]) {
        cls = this.classifyCodeToken(tok, tok);
      } else if (this.matchers.asset(tok)) {
        cls = 'vs-asset';
      } else if (this.matchers.enum(tok)) {
        cls = 'vs-enum';
      } else if (this.matchers.class(tok)) {
        cls = 'vs-class';
      } else if (nextChar === '(' || this.matchers.func(tok)) {
        cls = 'vs-func';
      }

      out += `<span class="${cls}" data-tok="${escapeHtml(tok)}">${escapeHtml(tok)}</span>`;
      last = tokenRe.lastIndex;
    }

    if (last < sig.length) out += escapeHtml(sig.slice(last));
    return out;
  }

  getTokenHoverInfo(tok, cls = '', projectSymbolLookup = null) {
    const t = String(tok || '').trim();
    if (!t) return null;

    if (this.symbols[t]) {
      const sym = this.symbols[t];
      return {
        title: t,
        kind: sym.kind || 'Symbol',
        cls: this.classifyCodeToken(t, t),
        file: sym.file || '',
        sig: sym.sig || '',
        desc: Array.isArray(sym.how) && sym.how.length ? sym.how[0] : '',
        clickable: true
      };
    }

    const lookupFn = typeof projectSymbolLookup === 'function' ? projectSymbolLookup : this.projectSymbolLookup;
    if (lookupFn) {
      const proj = lookupFn(t);
      if (proj) {
        return {
          title: proj.name || t,
          kind: proj.kind || 'Project Symbol',
          cls: cls || this.classifyCodeToken(t, null),
          file: proj.file || '',
          sig: proj.sig || '',
          desc: proj.doc || `${proj.file ? `${proj.file}에 정의된 ` : ''}프로젝트 내부 심볼입니다.`,
          clickable: !!proj.clickable,
          targetFile: proj.targetFile || ''
        };
      }
    }

    if (TOKEN_GLOSSARY[t]) {
      const g = TOKEN_GLOSSARY[t];
      return {
        title: t,
        kind: g.kind,
        cls: cls || this.classifyCodeToken(t, null),
        desc: g.desc,
        clickable: false
      };
    }

    const headerInfo = inferHeaderHoverInfo(t);
    if (headerInfo) return headerInfo;

    const inferred = inferPatternHoverInfo(t, cls);
    if (inferred) return inferred;

    if (cls === 'vs-func') {
      return { title: t, kind: 'Function / Method', cls, desc: '함수 또는 메서드 식별자입니다.', clickable: false };
    }
    if (cls === 'vs-class') {
      return { title: t, kind: 'Class / Type', cls, desc: '클래스·구조체·타입 식별자입니다.', clickable: false };
    }
    if (cls === 'vs-enum') {
      return { title: t, kind: 'Interface / Enum', cls, desc: '인터페이스 또는 열거형·타입 정의입니다.', clickable: false };
    }
    if (cls === 'vs-macro') {
      return { title: t, kind: 'Macro / Decorator', cls, desc: '컴파일·리플렉션·프레임워크용 매크로 또는 데코레이터입니다.', clickable: false };
    }
    return null;
  }

  /**
   * Renders item text into safe HTML, converting both markdown backticks (`Sym`)
   * and legacy <code>Sym</code> tags into normalized <code> elements while escaping other HTML.
   */
  formatInlineCodeHtml(raw) {
    const str = String(raw || '');
    const segments = [];
    const codeRe = /`([^`]+)`|<code>([\s\S]*?)<\/code>/gi;
    let last = 0;
    let m;

    while ((m = codeRe.exec(str)) !== null) {
      if (m.index > last) {
        segments.push(escapeHtml(str.slice(last, m.index)));
      }
      const codeContent = m[1] !== undefined ? m[1] : m[2];
      segments.push(`<code>${escapeHtml(codeContent)}</code>`);
      last = codeRe.lastIndex;
    }

    if (last < str.length) {
      segments.push(escapeHtml(str.slice(last)));
    }
    return segments.join('');
  }
}
