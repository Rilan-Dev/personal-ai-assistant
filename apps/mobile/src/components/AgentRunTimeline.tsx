import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import {isLaunchableAppLabel} from '@paa/agent-contracts';
import type { AgentTraceEvent, ToolCall } from '@paa/agent-contracts';
import {AgentElapsedClock} from './AgentElapsedClock';

type ToolState='running'|'completed'|'failed'|'approval'|'unknown';
type ActivityRow={kind:'tool';id:string;toolId:string;label:string;state:ToolState;startedAtMs?:number;durationMs?:number};
type PhaseRow={kind:'phase';id:string;label:string;state:'working'|'completed'|'stopped';startedAtMs?:number};
type Row=ActivityRow|PhaseRow;
type RenderItem=
  |{kind:'single';key:string;row:Row}
  |{kind:'group';key:string;rows:ActivityRow[]};
const RECENT_AGENT_ITEMS=9;

function durationLabel(value:number|undefined):string|null {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)return null;
  if(value<1_000)return '<1s';
  if(value<60_000){
    const seconds=value/1_000;
    return `${seconds.toFixed(seconds<10?1:0).replace(/\.0$/,'')}s`;
  }
  const minutes=Math.floor(value/60_000);
  const seconds=Math.floor(value/1_000)%60;
  return seconds?`${minutes}m ${seconds}s`:`${minutes}m`;
}

function toolLabel(call:ToolCall):string {
  switch(call.toolId){
    case 'device.status':return 'Check Android status';
    case 'device.battery_status':return 'Read battery status';
    case 'device.storage_status':return 'Read device storage';
    case 'device.inspect_home_apps':return 'Inspect home app icons';
    case 'device.visible_controls':return 'Read safe visible controls';
    case 'device.open_app':return typeof call.input.app==='string'&&isLaunchableAppLabel(call.input.app)
      ?'Open '+call.input.app:'Open app';
    case 'device.open_camera':return 'Open camera';
    case 'device.browser_search':return 'Open browser search';
    case 'device.open_notification_shade':return 'Open notification shade';
    case 'screen.scroll':return ['up','down','left','right'].includes(String(call.input.direction))
      ?'Scroll '+call.input.direction:'Scroll screen';
    case 'device.set_flashlight':return typeof call.input.enabled==='boolean'
      ?`Turn flashlight ${call.input.enabled?'on':'off'}`:'Change flashlight';
    case 'screen.observe':return 'Read released screen icons';
    case 'screen.suggest_navigation':return 'Suggest a screen route';
    case 'screen.tap_label':
    case 'screen.tap_observed':return 'Tap approved screen control';
    case 'screen.key_action':return 'Use approved Android navigation';
    case 'screen.open_whatsapp_chat':return 'Open verified WhatsApp chat';
    case 'screen.compose_whatsapp':
    case 'screen.compose_message':return 'Prepare reviewed message';
    case 'screen.send_whatsapp':
    case 'screen.send_message':return 'Send reviewed message';
    case 'screen.fill_text':return 'Enter reviewed text';
    case 'conversation.search_history':return 'Search earlier chat';
    default:return 'Run '+call.toolId;
  }
}

function buildRows(events:readonly AgentTraceEvent[]):Row[]{
  const rows:Row[]=[];
  const findTool=(callId:string)=>{
    for(let i=rows.length-1;i>=0;i--){
      const row=rows[i];
      if(row?.kind==='tool'&&row.id===callId)return row;
    }
    return null;
  };
  for(const event of events){
    if(event.type==='planning'){
      const last=rows.at(-1);
      if(last?.kind!=='phase'||last.state!=='working')
        rows.push({kind:'phase',id:'planning-'+event.iteration,
          label:'Choosing the next tool',state:'working',
          ...(typeof event.atMs==='number'&&Number.isSafeInteger(event.atMs)?{startedAtMs:event.atMs}:{})});
    }else if(event.type==='executing'){
      if(rows.at(-1)?.kind==='phase'&&(rows.at(-1) as PhaseRow).state==='working')rows.pop();
      const existing=findTool(event.call.callId);
      const startedAtMs=Number.isSafeInteger(event.atMs)?event.atMs:undefined;
      if(existing){
        existing.state='running';
        existing.startedAtMs=startedAtMs;
        existing.label=toolLabel(event.call);
        delete existing.durationMs;
      }else rows.push({kind:'tool',id:event.call.callId,toolId:event.call.toolId,
        label:toolLabel(event.call),state:'running',
        ...(startedAtMs!==undefined?{startedAtMs}:{})});
    }else if(event.type==='tool_result'){
      const row=findTool(event.callId);
      if(row){
        row.state=event.outcome.status==='success'?'completed':'failed';
        const completedAtMs=event.atMs;
        if(typeof completedAtMs==='number'&&Number.isSafeInteger(completedAtMs)&&
            row.startedAtMs!==undefined&&completedAtMs>=row.startedAtMs)
          row.durationMs=completedAtMs-row.startedAtMs;
      }
    }else if(event.type==='approval_required'){
      if(rows.at(-1)?.kind==='phase'&&(rows.at(-1) as PhaseRow).state==='working')rows.pop();
      const existing=findTool(event.call.callId);
      if(existing){existing.state='approval';existing.label=toolLabel(event.call);}
      else rows.push({kind:'tool',id:event.call.callId,
        toolId:event.call.toolId,label:toolLabel(event.call),state:'approval'});
    }else if(event.type==='completed'){
      if(rows.at(-1)?.kind==='phase'&&(rows.at(-1) as PhaseRow).state==='working')rows.pop();
      rows.push({kind:'phase',id:'completed',label:'Task complete',state:'completed'});
    }else if(event.type==='stopped'){
      if(rows.at(-1)?.kind==='phase'&&(rows.at(-1) as PhaseRow).state==='working')rows.pop();
      for(const row of rows)if(row.kind==='tool'&&row.state==='running')row.state='unknown';
      rows.push({kind:'phase',id:'stopped',label:'Task stopped',state:'stopped'});
    }
  }
  return rows;
}

function groupRows(rows:readonly Row[]):RenderItem[]{
  const items:RenderItem[]=[];
  let completed:ActivityRow[]=[];
  const flush=()=>{
    if(completed.length>=2)
      items.push({kind:'group',key:'group:'+completed[0]!.id,rows:completed});
    else for(const row of completed)items.push({kind:'single',key:'tool:'+row.id,row});
    completed=[];
  };
  for(const row of rows){
    if(row.kind==='tool'&&row.state==='completed')completed.push(row);
    else{
      flush();
      items.push({kind:'single',key:row.kind==='tool'?'tool:'+row.id:'phase:'+row.id,row});
    }
  }
  flush();
  return items;
}

function ToolRow({row}:{row:ActivityRow}){
  const status=row.state==='running'?'Working…':row.state==='approval'?'Waiting for approval':
    row.state==='completed'?'Completed':row.state==='unknown'?'Outcome unknown · Check the target app or service before retrying':'Needs attention';
  const duration=durationLabel(row.durationMs);
  return <View accessible accessibilityLabel={`${row.label}. ${status}`}
    style={styles.row}>
    {row.state==='running'?<ActivityIndicator size="small" color="#A5B4FC"/>:
      <Text style={[styles.mark,row.state==='completed'?styles.ok:
        row.state==='failed'||row.state==='unknown'?styles.failed:styles.pending]}>
        {row.state==='completed'?'✓':row.state==='failed'||row.state==='unknown'?'!':row.state==='approval'?'•':'·'}
      </Text>}
    <View style={styles.textWrap}>
      <Text style={styles.label} numberOfLines={1}>{row.label}</Text>
      <View style={styles.statusRow}>
        <Text style={styles.status}>{status}</Text>
        {row.state==='running'&&row.startedAtMs!==undefined&&<AgentElapsedClock startedAtMs={row.startedAtMs}/>}
        {row.state!=='running'&&duration&&<Text style={styles.status}> · {duration}</Text>}
      </View>
    </View>
  </View>;
}

function Phase({row}:{row:PhaseRow}){
  return <View accessible accessibilityLabel={row.label} style={styles.row}>
    {row.state==='working'?<ActivityIndicator size="small" color="#A5B4FC"/>:
      <Text style={[styles.mark,row.state==='completed'?styles.ok:styles.failed]}>
        {row.state==='completed'?'✓':'!'}</Text>}
    <Text style={styles.label}>{row.label}</Text>
    {row.state==='working'&&row.startedAtMs!==undefined&&<AgentElapsedClock startedAtMs={row.startedAtMs}/>}
  </View>;
}

function CompletedGroup({rows}:{rows:ActivityRow[]}){
  const [expanded,setExpanded]=useState(false);
  return <View style={styles.group}>
    <Pressable accessibilityRole="button"
      accessibilityLabel={`${expanded?'Hide':'Show'} ${rows.length} completed agent steps`}
      accessibilityState={{expanded}} onPress={()=>setExpanded(value=>!value)}
      style={styles.groupButton}>
      <Text style={[styles.mark,styles.ok]}>✓</Text>
      <Text style={styles.groupLabel}>{rows.length} completed steps</Text>
      <Text style={styles.disclosure}>{expanded?'Hide':'Details'}</Text>
    </Pressable>
    {expanded&&<View style={styles.groupDetails}>
      {rows.map(row=><ToolRow key={row.id} row={row}/>)}</View>}
  </View>;
}

export function AgentRunTimeline({events}:{events:readonly AgentTraceEvent[]}){
  const [showEarlier,setShowEarlier]=useState(false);
  const allItems=groupRows(buildRows(events));
  const items=showEarlier?allItems:allItems.slice(-RECENT_AGENT_ITEMS);
  if(!allItems.length)return null;
  return <View style={styles.container} accessibilityLabel="Agent run activity">
    <Text style={styles.heading}>Agent activity</Text>
    {allItems.length>RECENT_AGENT_ITEMS&&<Pressable accessibilityRole="button"
      accessibilityLabel={showEarlier?`Show latest ${RECENT_AGENT_ITEMS} agent steps`:`Show ${allItems.length-RECENT_AGENT_ITEMS} earlier agent steps`}
      accessibilityState={{expanded:showEarlier}} style={styles.historyButton}
      onPress={()=>setShowEarlier(value=>!value)}>
      <Text style={styles.historyLabel}>{showEarlier?`Show latest ${RECENT_AGENT_ITEMS} steps`:`Show ${allItems.length-RECENT_AGENT_ITEMS} earlier steps`}</Text>
    </Pressable>}
    {items.map(item=>item.kind==='group'
      ?<CompletedGroup key={item.key} rows={item.rows}/>
      :item.row.kind==='tool'
        ?<ToolRow key={item.key} row={item.row}/>
        :<Phase key={item.key} row={item.row}/>)}
  </View>;
}

const styles=StyleSheet.create({
  container:{marginTop:10,gap:6,borderLeftWidth:1,borderLeftColor:'#39435B',paddingLeft:10},
  historyButton:{alignSelf:'flex-start',minHeight:30,justifyContent:'center',paddingHorizontal:7},
  historyLabel:{fontSize:11,fontWeight:'600',color:'#A5B4FC'},
  heading:{fontSize:11,fontWeight:'700',letterSpacing:0.4,color:'#92A1BD',textTransform:'uppercase'},
  row:{minHeight:30,flexDirection:'row',alignItems:'center',gap:8},
  mark:{width:18,textAlign:'center',fontSize:14,fontWeight:'700'},
  ok:{color:'#86EFAC'},failed:{color:'#FCA5A5'},pending:{color:'#FDE68A'},
  textWrap:{flex:1},label:{fontSize:12,fontWeight:'600',color:'#D5DDF0'},statusRow:{flexDirection:'row',alignItems:'center'},
  status:{fontSize:10,color:'#92A1BD',marginTop:1},
  group:{gap:4},groupButton:{minHeight:34,flexDirection:'row',alignItems:'center',gap:8},
  groupLabel:{flex:1,fontSize:12,fontWeight:'600',color:'#D5DDF0'},
  disclosure:{fontSize:11,color:'#A5B4FC'},
  groupDetails:{marginLeft:8,gap:5,borderLeftWidth:1,borderLeftColor:'#39435B',paddingLeft:9}
});
