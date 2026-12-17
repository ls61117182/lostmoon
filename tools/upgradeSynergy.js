'use strict';
// Offline design worksheet. The game does not import this module.
const UpgradeSynergy = (() => {
  const references = {
    视野:'tests/CampaignUpgradeEvaluation.test.js', 预览:'tests/BattleShotPreview.test.js',
    保护:'tests/CampaignUpgradeEvaluation.test.js', 菜单:'tests/PlayerActionMatrix.test.js',
    骰池:'assets/scripts/core/ActionDice.ts', 事件:'assets/scripts/core/TurnEndEventApply.ts',
    车组:'tests/CampaignUpgradeEffects.test.ts', 储备:'tests/TestGameMode.test.js',
  };
  const cards = [
    ['commander_cupola','车长观测塔','车长在岗且关舱','关舱后近距视野加 1，覆盖重复不计','视野'],
    ['improved_optics','改进瞄准镜','炮手视野或适用命中检定','视野加 1，适用检定减 1，各计一次','预览'],
    ['wet_ammo_rack','湿式弹药架','伤害表仍有摧毁结果','原位取消该结果，不重掷','保护'],
    ['spall_liner','防崩落衬层','伤害表出现乘员检定','只取消该检定，不拦其他来源','保护'],
    ['automatic_extinguisher','自动灭火器','着火且有杂项 2 或 3','每颗手动灭火一次，火势减 1','菜单'],
    ['side_skirts','裙板','适用前侧或后侧判定','对应面加 1，同次结果只算一次','保护'],
    ['wide_tracks','宽履带','有效骰池地形为泥地或海滩','每类池加 1，受下限与多格占地影响','骰池'],
    ['improved_transmission','改进变速箱','移动 1、5、6 且方向合法','每颗只用一个方向，不增加转向','菜单'],
    ['smoke_launcher','烟幕发射器','杂项 2 或 4，当前格允许布烟','消耗一颗布烟，禁用条件不变','菜单'],
    ['intercom','车内通话器','进入杂项阶段','杂项池加 1，净增最多一颗','骰池'],
    ['ready_rack','预备弹架','攻击 5 或 6 且允许装填','每颗增加一个进度，不重复显示同效果对子','菜单'],
    ['mine_roller','扫雷滚筒','对应地雷事件通过地形与状态检查','只豁免实际符合的该次事件','事件'],
    ['camouflage_net','伪装网','已隐蔽且敌方距离大于 2 格','限制符合条件的目标选择，不保证减少行动','视野'],
    ['reinforced_transmission','强化传动机构','机械故障事件或攻击瘫痪','前者按事件豁免，后者每关首次','保护'],
    ['commander_ballistic_shield','车长防弹护盾','同点命中或狙击导致车长死亡','两种来源每关共用一次','保护'],
    ['emergency_medical_kit','应急医疗包','进入后续关或在后续关刚获得，且有阵亡成员','按岗位顺序恢复一人，不能累计','车组'],
    ['ammo_handling_optimization','弹药搬运优化','混合阶段结束仍有攻击骰','最低点一颗带入下回合，换关清空','储备'],
    ['new_gun_mantlet','新型炮盾','符合炮盾判定','适用时加 1，范围外为零','保护'],
    ['hvap','硬芯穿甲弹 HVAP','持有该项且有剩余额度','每关两枚含已装入，换下未用的退回','预览'],
    ['paired_refund','默契车组','开发版可试，首次成功完成原生同类对子','每回合返一颗，仅本阶段单用，不能再配对或储备','试验甲'],
    ['adjacent_move','灵活调度','开发版可试，两颗相邻移动骰均不能单独前进','每回合至多一次驾驶员前进，仍付两颗','试验乙'],
    ['chosen_reserve','有备无患','开发版可试，混合阶段结束有合格余骰','主动指定一颗攻击或移动骰，共享唯一储备位','试验丙'],
  ].map(([id,name,condition,cap,source],i)=>({n:i+1,id,name,condition,cap,source,
    reference:references[source] || 'docs/UpgradeSynergy.md',trial:i>=19}));

  const kinds = {
    plus:['互补','＋','一项增加另一项的有效机会，或使其可用于新的选择。'],
    cost:['竞争','争','同一颗骰、同一时点或互斥状态迫使玩家取舍。'],
    overlap:['部分替代','替','一项在特定状态下减少另一项的必要性。'],
    block:['冲突','禁','同一触发或储备位需要明确排除或覆盖。'],
    risk:['重点测上限','险','可能压缩成本或叠加收益，强度仍待实测。'],
    neutral:['未见直接联动','·','目前未找到直接的资源、触发或顺序依赖。仍可分别生效。'],
  };
  // Each row is an unordered pair. Order is stated in the scenario, not implied by the indices.
  const links = [
    [1,2,'overlap','视野覆盖','关舱后分别比对近距与炮手方向的新增可见格。重合格只算一次。'],
    [1,10,'plus','杂项池与舱盖','先关舱再投杂项，比较通话器能否补回放弃开舱的那一颗。'],
    [1,13,'cost','杂项对子','开舱且未隐蔽时，同一对只能关舱或隐蔽。先关舱再隐蔽需要第二对。'],
    [1,15,'plus','车长状态','先保护车长，再关舱检查观测塔是否继续有效。另测一直关舱时的保护机会。'],
    [1,16,'plus','跨关岗位','下关先恢复车长，再比较关舱视野。若恢复的是其他岗位，此联动不发生。'],
    [2,7,'plus','攻击池','适用地形先算实际增骰，再看是否多出一次适用命中检定。没有可用目标时不计。'],
    [2,10,'plus','杂项 6','先核对通话器净增，再查杂项 6 是否实际出现、炮手是否在岗，最后检查相应检定。'],
    [2,11,'plus','攻击 5、6','在尚差一个进度时先用一颗补进度，再用另一颗检查命中修正。对照用 1、2 支付的情况。'],
    [2,17,'plus','攻击余骰','确认实际带入的骰面，再查是否支持下一轮受修正的动作。低点先付原有成本。'],
    [2,19,'risk','同一行动的不同检定','同一局面分别移除一项，记录两项各改变哪一步。不得将两个修正合并到同一次检定。'],
    [3,4,'neutral','同一伤害表的不同结果','分别检查原始结果。取消一项不会顺延到另一项，记录两类保护覆盖的不同结果。'],
    [3,6,'overlap','先判防护','先检查裙板是否改变判定，再检查摧毁是否实际出现。前一步已拦下则后一步无机会。'],
    [3,18,'overlap','先判防护','先算炮盾，再查是否仍有摧毁结果。不能同时各记一次救局。'],
    [4,6,'overlap','先判防护','若裙板已改变结果，不能再给衬层记一次取消。用相同输入关闭裙板对照。'],
    [4,16,'overlap','跨关岗位','先取消检定，下一关仅从真实阵亡名单恢复。其他来源的阵亡仍可恢复。'],
    [4,18,'overlap','先判防护','复核炮盾生效后的实际乘员检定。没有后续检定时衬层没有收益。'],
    [5,7,'plus','杂项池','在适用地形增加杂项骰，比较着火时 2、3 点的可用次数。'],
    [5,9,'cost','杂项 2','同时允许灭火、修复和布烟时只能选择一个。海滩禁烟时重新检查竞争是否消失。'],
    [5,10,'plus','杂项池','先算净增，再核对着火时额外的 2、3 点是否改变取舍。'],
    [5,13,'cost','杂项 2、3 的对子','着火且可隐蔽时，先用一颗灭火就拆掉该对。核对余骰能否另成对。'],
    [5,14,'plus','杂项 2、3','保护阻止瘫痪时，原本要修复的骰可用于灭火。保护消耗后再次受损时，复核同骰竞争是否回来。'],
    [6,18,'risk','同次防护','调整游戏内朝向使两项都适用，分别去掉一项再去掉两项。合计最多加 2，改变结果只记一次。'],
    [7,8,'plus','移动池','先核对泥地或海滩净增，再查 1、5、6 是否新增合法方向。'],
    [7,9,'cost','杂项池与地形','先按地形加骰再查禁烟。海滩加骰不解锁布烟，换到泥地作为对照。'],
    [7,10,'risk','杂项池','地形满足时共同修正同一池，名义最多加 2。用骰池下限和双格占地再测净增。'],
    [7,11,'plus','攻击池','先算攻击池，再核对多出的 5、6 是否能改作装填。没有可选项时不能折算成多一次行动。'],
    [7,13,'plus','杂项对子','适用地形增加杂项骰后仍需检查隐蔽是否合法。禁隐蔽地形只有增骰收益。'],
    [7,17,'plus','攻击余骰','增骰后再求未用攻击骰的最小点数。新增低点可能改变自动保留对象。'],
    [8,12,'plus','移动 1、5、6 与落点','先选新增方向，再核对回合事件是否匹配落点。仅在实际豁免时计事件收益。'],
    [8,13,'cost','移动与隐蔽','普通移动解除隐蔽。比较先移动再用杂项对子，与维持隐蔽并放弃移动。'],
    [8,14,'plus','机动状态','先取消一次瘫痪，再核对新增方向能否执行。已经瘫痪时变速箱不能解除限制。'],
    [9,10,'plus','杂项池','先看是否新增 2、4 点，再查当前位置是否允许布烟。'],
    [9,13,'cost','杂项 2、4 的对子','单用一颗布烟会拆对。两种状态分开核对，不将布烟等同于进入隐蔽。'],
    [10,13,'plus','杂项对子','净增骰可能使一颗孤骰成对。先确认合法隐蔽，再核对距离限制。'],
    [10,14,'plus','杂项修复','首次瘫痪保护消耗后，检查后续受损时额外杂项骰是否给出修复选项。'],
    [10,15,'plus','杂项池与舱盖','开舱车长的杂项加骰与通话器分别计算，护盾只在对应事件实际发生时消耗。'],
    [10,19,'plus','杂项 6','先核对杂项 6 的岗位，再比较有限资源的使用窗口。不能突破每关额度。'],
    [11,17,'cost','攻击 5、6','低点用完后，立即改作装填或留到下轮。尚有更低点时先核对自动保留对象。'],
    [11,19,'plus','攻击 5、6','先确认额度和可用状态，再用一颗增加进度。未完成前不能算成一次使用。'],
    [13,14,'plus','杂项对子与机动状态','保护仍有效时可保留隐蔽条件。再次瘫痪后重新检查对子，不能绕过状态限制。'],
    [14,16,'neutral','车辆与人员分列','分别复核瘫痪保护与成员恢复。恢复驾驶员不会清除车辆瘫痪。'],
    [15,16,'overlap','车长状态','本关先看护盾实际消耗，下关再查首位可恢复成员。护盾保住车长可能让医疗包恢复别人。'],
    [17,19,'plus','攻击 1、2','最低余骰带入后确认下一回合的合法选项。额度用尽时保留骰不能补额度。'],
    [1,20,'plus','杂项对子','成功用对子关舱后再核对近距视野。返还骰只在杂项阶段单用。'],
    [2,20,'risk','攻击 5、6 对子','原生精确动作已有修正。若再返一颗，比较单骰方案是否仍值得选。'],
    [5,20,'plus','杂项 2、3 对子','先成功完成隐蔽或关舱，再将返还骰用于灭火，仍须着火。'],
    [7,20,'risk','三类骰池','增骰提高成对机会。首次返还在三个骰池之间共享，不按池重置。'],
    [8,20,'plus','移动 1、5、6 对子','先用原生副驾驶转向，再用返还骰选方向。被单骰替代的对子动作不能套取返还。'],
    [9,20,'plus','杂项 2、4 对子','先完成原生对子，再检查返还骰布烟是否合法。禁烟格不放宽。'],
    [10,20,'risk','杂项对子','前一阶段若已返还，通话器加骰组成的对子仍付两颗。不得按阶段再次返还。'],
    [11,20,'risk','攻击 5、6 对子','成功使用原生精确动作后返一颗，测试是否总能立即补进度。重复的装填对子仍隐藏。'],
    [13,20,'plus','杂项对子','先合法进入隐蔽，再核对返还骰的单用动作是否破坏隐蔽。'],
    [16,20,'plus','岗位对子','先核对恢复岗位，缺岗时对子不可提交，不得先返后判。'],
    [17,20,'block','返还的攻击骰','返还骰不进储备候选集。其他原始未用攻击骰仍按最低点保留一颗。'],
    [19,20,'risk','攻击对子','返还只恢复一次单骰选择，不返还额度或已支付的资源。'],
    [7,21,'plus','移动池','适用地形先增骰，再枚举相邻且单骰不能前进的组合。每回合最多一次。'],
    [8,21,'overlap','移动 1＋2','改进变速箱已允许 1 单独前进，该组不显示相邻前进。换 2＋3 验证仍有独立用途。'],
    [13,21,'cost','两颗移动骰','相邻前进仍解除隐蔽。先比较保持现状与支付两骰的代价。'],
    [14,21,'plus','移动相邻骰','先查是否仍瘫痪，再查驾驶员和边界。用掉保护不等于下一次仍可前进。'],
    [16,21,'plus','驾驶员岗位','先按实际顺序恢复，再查驾驶员是否在岗。不能用相邻骰代替缺岗。'],
    [1,22,'neutral','储备位与舱盖','关舱改变视野，不改变储备资格。对照相同余骰检查储备列表。'],
    [5,22,'neutral','分阶段','杂项 2、3 不进入本轮指定储备范围，不能借此跨回合存灭火骰。'],
    [7,22,'risk','混合池余骰','增骰后可挑选的点数变多，储备仍限一颗，禁止把上轮带入骰继续储备。'],
    [8,22,'plus','移动 1、5、6','当前方向可用时，比较立即移动和指定保留。下回合仍要核对方向和阻挡。'],
    [10,22,'neutral','分阶段','通话器只增加杂项骰。指定储备在进入杂项前完成，不能回头改选。'],
    [11,22,'cost','攻击 5、6','现在增加进度或指定留到下轮。保留其中一颗会放弃本轮用它执行动作。'],
    [17,22,'block','唯一储备位','首测互斥。替换对照中指定成功则覆盖自动保留，放弃指定才回退自动规则。总数不超过一颗。'],
    [19,22,'plus','攻击骰与额度','带入原骰面后按当时剩余额度判定，储备不恢复次数。'],
    [20,21,'risk','原生对子与相邻移动骰','相邻动作不能触发返还，返还骰不能参与相邻组合。分别提交各一次，验证不会循环。'],
    [20,22,'block','返还骰与储备位','返还骰不能指定留存。其他未用新骰可以储备一颗。'],
    [21,22,'cost','移动 1＋2','选择相邻前进就支付两颗，保留其中一颗则失去这次组合。'],
  ];
  const linkMap = new Map(links.map(([a,b,kind,resource,order])=>[a+'-'+b,{kind,resource,order}]));
  if (linkMap.size !== links.length) throw Error('组合重复');
  function pair(x,y) {
    const a = cards[Math.min(x,y)-1], b = cards[Math.max(x,y)-1];
    if (!a || !b || a === b) throw Error('请选择两个不同项目');
    const link = linkMap.get(a.n+'-'+b.n);
    return {a,b,trial:a.trial||b.trial,...(link || {kind:'neutral',resource:'未识别共同支付或触发条件',
      order:'固定同一局面，分别只开左项、只开右项、两项同时开。记录下方两个条件是否改变对方的机会，未满足时不推断强弱。'})};
  }
  const pairs = cards.flatMap(a=>cards.slice(a.n).map(b=>pair(a.n,b.n)));
  if (pairs.filter(p=>linkMap.has(p.a.n+'-'+p.b.n)).length !== links.length) throw Error('组合编号错误');
  const chance = k => {
    const miss = n => [0,1,2].reduce((v,i)=>v*Math.max(0,n-i-k)/(n-i),1);
    return 1-miss(18)*miss(17);
  };
  // A paper ledger, not a second combat resolver. Mark an action only after it succeeds.
  function start(rules = {}) {
    if (rules.auto && rules.reserve && !rules.replace) throw Error('首测时两种储备互斥');
    const dice = ['attack','move'].flatMap((type,i) => (i ? [1,2,4,5] : [1,2,3,3,5,6])
      .map((pip,index)=>({type,pip,id:(i?'M':'A')+(index+1),used:false,returned:false})));
    return {rules:{...rules},dice,refundUsed:false,adjacentUsed:false,log:[]};
  }
  function choices(state, selected) {
    const r = state.rules;
    const picked = state.dice.filter(d=>selected.includes(d.id) && !d.used);
    if (picked.length !== selected.length || !picked.length || picked.length>2) return [];
    const [a,b] = picked;
    const moves = a.type === 'move';
    const forward = p=>p>=5 || (p===1 && r.gear);
    const result = [];
    const add = (code,label)=>result.push({code,label});
    if (!b) {
      if (moves) {
        if (forward(a.pip)) add('advance','前进');
        if (a.pip===1 || (a.pip>=5 && r.gear)) add('reverse','后退');
        if (a.pip>=2 && a.pip<=4) add('turn','转向');
      } else {
        if (a.pip<=2 || (r.rack && a.pip>=5)) add('load','装填一步');
        if (a.pip===3 || a.pip===4) add('mg','机枪');
        if (a.pip>=5) add('gun','主炮或炮塔转向');
      }
      return result;
    }
    if (a.returned || b.returned || a.type!==b.type) return [];
    if (a.pip===b.pip) {
      // In this fixed deal only the two attack threes are equal in the same pool.
      if (!moves && a.pip===3) {
        if (!r.noLoader) add('loader','装填手装填一步');
        if (!r.noGunner) add('gunner','炮手主炮动作');
      }
    } else if (moves && r.adjacent && !state.adjacentUsed && !r.noDriver && Math.abs(a.pip-b.pip)===1
               && !forward(a.pip) && !forward(b.pip)) add('adjacent','相邻前进');
    return result;
  }
  function commit(state,selected,code) {
    const action = choices(state,selected).find(o=>o.code===code);
    if (!action) throw Error('不满足支付条件');
    // The other matching die returns. The clicked die stays spent.
    const refund = selected.length===2 && code!=='adjacent' && state.rules.refund && !state.refundUsed;
    const dice = state.dice.map(d=>{
      if (!selected.includes(d.id)) return d;
      return refund && d.id===selected[1] ? {...d,returned:true} : {...d,used:true};
    });
    const note = selected.join(' + ')+' · '+action.label+(refund?' · 返还 '+selected[1]:'');
    return {...state,dice,log:[...state.log,note],refundUsed:state.refundUsed||!!refund,
      adjacentUsed:state.adjacentUsed||code==='adjacent'};
  }
  function finish(state,selectedId=null) {
    const available = state.dice.filter(d=>!d.used && !d.returned);
    const chosen = available.find(d=>d.id===selectedId);
    if (selectedId!=null && (!state.rules.reserve || !chosen)) throw Error('该骰不能指定储备');
    const lowest = available.filter(d=>d.type==='attack').sort((a,b)=>a.pip-b.pip)[0];
    const carry = chosen || (state.rules.auto && lowest) || null;
    return {left:state.dice.filter(d=>!d.used).length,carry:carry?.id??null,
      type:carry?.type??null,pip:carry?.pip??null,source:chosen?'指定':carry?'自动':'无'};
  }
  function csv(trials=false) {
    const headers = ['编号甲','项目甲','编号乙','项目乙','范围','关系假设','共同资源或条件','先后与对照','甲条件','甲上限','乙条件','乙上限','甲依据','乙依据'];
    const rows = pairs.filter(p=>trials||!p.trial).map(({a,b,trial,kind,resource,order})=>[
      a.n,a.name,b.n,b.name,trial?'试验候选':'现有强化',kinds[kind][0],resource,order,
      a.condition,a.cap,b.condition,b.cap,a.reference,b.reference]);
    return '\uFEFF'+[headers,...rows].map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
  }
  return {cards,kinds,pair,pairs,chance,start,choices,commit,finish,csv};
})();
if (typeof module !== 'undefined') module.exports = UpgradeSynergy;
