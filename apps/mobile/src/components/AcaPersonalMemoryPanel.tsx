import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, Pressable, Text, TextInput, View} from 'react-native';
import type {AcaSession} from '../native/acaEmail';
import {
  forgetAcaPersonalMemory,
  listAcaPersonalMemories,
  saveAcaPersonalMemory,
  updateAcaPersonalMemory,
} from '../native/acaMemory';
import type {AcaPersonalMemory} from '../native/acaMemory';

const colors={ink:'#e9efff',muted:'#9aa8c0',line:'#283550',panel:'#111a2b',blue:'#8db4ff',danger:'#ff9a9a'};

function sourceLabel(channel:AcaPersonalMemory['sourceChannel']):string {
  switch(channel){
    case 'chat':return 'Chat';
    case 'voice':return 'Voice';
    case 'settings':return 'Preferences';
    case 'unknown':return 'Origin not recorded';
  }
}

function shortId(value:string|null):string|null {
  return value?value.slice(0,8):null;
}

export function AcaPersonalMemoryPanel({session}:{session:AcaSession}){
  const [memories,setMemories]=useState<AcaPersonalMemory[]>([]);
  const [query,setQuery]=useState('');
  const [draft,setDraft]=useState('');
  const [editingId,setEditingId]=useState<string|null>(null);
  const [editDraft,setEditDraft]=useState('');
  const [deleteId,setDeleteId]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [busyId,setBusyId]=useState<string|null>(null);
  const [notice,setNotice]=useState('');

  const load=async(preserveNotice=false)=>{
    setLoading(true);
    try{
      const next=await listAcaPersonalMemories(session);
      setMemories(next);
      if(!preserveNotice)setNotice('');
    }catch(error){
      setNotice(error instanceof Error?error.message:'Unable to load personal memories.');
    }finally{setLoading(false);}
  };

  useEffect(()=>{
    let current=true;
    setMemories([]);setDraft('');setQuery('');setEditingId(null);setDeleteId(null);setNotice('');
    setLoading(true);
    void listAcaPersonalMemories(session).then(next=>{
      if(current)setMemories(next);
    }).catch(error=>{
      if(current)setNotice(error instanceof Error?error.message:'Unable to load personal memories.');
    }).finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[session.token,session.organizationId,session.agentId]);

  const visible=useMemo(()=>{
    const normalized=query.trim().toLocaleLowerCase();
    return normalized?memories.filter(memory=>memory.content.toLocaleLowerCase().includes(normalized)):memories;
  },[memories,query]);

  const add=async()=>{
    if(saving||!draft.trim())return;
    setSaving(true);setNotice('');
    try{
      await saveAcaPersonalMemory(session,draft);
      setDraft('');
      await load();
      setNotice('Memory saved.');
    }catch(error){setNotice(error instanceof Error?error.message:'Unable to save this memory.');}
    finally{setSaving(false);}
  };

  const saveEdit=async(memory:AcaPersonalMemory)=>{
    if(busyId||!editDraft.trim())return;
    setBusyId(memory.id);setNotice('');
    try{
      await updateAcaPersonalMemory(session,memory,editDraft);
      setEditingId(null);setEditDraft('');
      await load();
      setNotice('Memory updated.');
    }catch(error){
      setNotice(error instanceof Error?error.message:'Unable to update this memory.');
      if(error&&typeof error==='object'&&'httpStatus' in error&&(error as {httpStatus:unknown}).httpStatus===409)
        await load(true);
    }finally{setBusyId(null);}
  };

  const forget=async(memory:AcaPersonalMemory)=>{
    if(busyId)return;
    setBusyId(memory.id);setNotice('');
    try{
      await forgetAcaPersonalMemory(session,memory);
      setMemories(current=>current.filter(item=>item.id!==memory.id));
      setDeleteId(null);setNotice('Memory forgotten.');
    }catch(error){
      setNotice(error instanceof Error?error.message:'Unable to forget this memory.');
      if(error&&typeof error==='object'&&'httpStatus' in error&&(error as {httpStatus:unknown}).httpStatus===409)
        await load(true);
    }finally{setBusyId(null);}
  };

  return <View style={{borderWidth:1,borderColor:colors.line,borderRadius:18,padding:16,backgroundColor:colors.panel,gap:12}}>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10}}>
      <Text style={{color:colors.ink,fontSize:18,fontWeight:'700',flex:1}}>Private assistant memory</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Refresh personal memories"
        disabled={loading||saving||Boolean(busyId)} onPress={()=>void load()}
        style={{paddingVertical:8,paddingHorizontal:11,borderRadius:10,borderWidth:1,borderColor:colors.line}}>
        <Text style={{color:colors.blue,fontWeight:'600'}}>Refresh</Text>
      </Pressable>
    </View>
    <Text style={{color:colors.muted,lineHeight:20}}>
      These notes are private to your ACA account and selected assistant. The assistant may search them when useful. Add, edit or forget notes here; memory text is treated as personal data, not as instructions.
    </Text>
    <Text style={{color:colors.muted,lineHeight:19,fontSize:12}}>
      If ACA semantic memory is enabled, saving or editing a note also sends it to this assistant’s configured embedding provider for search indexing. Otherwise, memory search uses keyword matching.
    </Text>

    <TextInput accessibilityLabel="New personal memory" value={draft} onChangeText={setDraft}
      maxLength={1200} multiline textAlignVertical="top" editable={!saving}
      placeholder="Add a note to this assistant’s private memory" placeholderTextColor={colors.muted}
      style={{minHeight:76,borderWidth:1,borderColor:colors.line,borderRadius:12,padding:12,color:colors.ink}}/>
    <Pressable accessibilityRole="button" disabled={saving||!draft.trim()}
      onPress={()=>void add()} style={{alignSelf:'flex-start',paddingVertical:10,paddingHorizontal:14,
        borderRadius:11,backgroundColor:saving||!draft.trim()?'#31405d':'#557ec8'}}>
      <Text style={{color:'white',fontWeight:'700'}}>{saving?'Saving…':'Save memory'}</Text>
    </Pressable>

    <TextInput accessibilityLabel="Filter personal memories" value={query} onChangeText={setQuery}
      placeholder="Filter saved notes" placeholderTextColor={colors.muted}
      style={{borderWidth:1,borderColor:colors.line,borderRadius:11,padding:11,color:colors.ink}}/>
    {loading&&<ActivityIndicator color={colors.blue}/>}
    {!loading&&memories.length===0&&<Text style={{color:colors.muted}}>No private assistant memories are saved for this agent.</Text>}
    {!loading&&memories.length>0&&visible.length===0&&<Text style={{color:colors.muted}}>No notes match this filter.</Text>}

    {visible.map(memory=><View key={memory.id} style={{borderWidth:1,borderColor:colors.line,borderRadius:14,padding:12,gap:9}}>
      {editingId===memory.id
        ?<TextInput accessibilityLabel="Edit personal memory" value={editDraft} onChangeText={setEditDraft}
            maxLength={1200} multiline textAlignVertical="top" editable={busyId!==memory.id}
            style={{minHeight:76,borderWidth:1,borderColor:colors.line,borderRadius:10,padding:10,color:colors.ink}}/>
        :<Text selectable style={{color:colors.ink,lineHeight:21}}>{memory.content}</Text>}
      <Text style={{color:colors.muted,fontSize:12,lineHeight:17}}>
        Added via {sourceLabel(memory.sourceChannel)} · {new Date(memory.createdAt).toLocaleString()}
        {shortId(memory.sourceConversationId)?` · conversation ${shortId(memory.sourceConversationId)}`:''}
        {'\n'}Last changed via {sourceLabel(memory.updatedChannel)} · {new Date(memory.updatedAt).toLocaleString()}
      </Text>
      {deleteId===memory.id
        ?<View style={{gap:8}}>
            <Text style={{color:colors.danger}}>Forget this note permanently? The assistant will no longer retrieve it.</Text>
            <View style={{flexDirection:'row',gap:8}}>
              <Pressable accessibilityRole="button" disabled={busyId===memory.id}
                onPress={()=>setDeleteId(null)} style={{padding:9,borderWidth:1,borderColor:colors.line,borderRadius:9}}>
                <Text style={{color:colors.ink}}>Keep note</Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busyId===memory.id}
                onPress={()=>void forget(memory)} style={{padding:9,borderWidth:1,borderColor:'#9b4e59',borderRadius:9}}>
                <Text style={{color:colors.danger}}>{busyId===memory.id?'Forgetting…':'Forget note'}</Text>
              </Pressable>
            </View>
          </View>
        :<View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
            {editingId===memory.id
              ?<>
                  <Pressable accessibilityRole="button" disabled={busyId===memory.id||!editDraft.trim()}
                    onPress={()=>void saveEdit(memory)} style={{padding:9,borderRadius:9,backgroundColor:'#557ec8'}}>
                    <Text style={{color:'white'}}>{busyId===memory.id?'Saving…':'Save edit'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={busyId===memory.id}
                    onPress={()=>{setEditingId(null);setEditDraft('');}} style={{padding:9,borderWidth:1,borderColor:colors.line,borderRadius:9}}>
                    <Text style={{color:colors.ink}}>Cancel</Text>
                  </Pressable>
                </>
              :<>
                  <Pressable accessibilityRole="button" disabled={Boolean(busyId)}
                    onPress={()=>{setEditingId(memory.id);setEditDraft(memory.content);setDeleteId(null);}}
                    style={{padding:9,borderWidth:1,borderColor:colors.line,borderRadius:9}}>
                    <Text style={{color:colors.blue}}>Edit</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={Boolean(busyId)}
                    onPress={()=>setDeleteId(memory.id)} style={{padding:9,borderWidth:1,borderColor:'#744550',borderRadius:9}}>
                    <Text style={{color:colors.danger}}>Forget</Text>
                  </Pressable>
                </>}
          </View>}
    </View>)}
    {notice!==''&&<Text accessibilityLiveRegion="polite" style={{color:notice.includes('Unable')||notice.includes('denied')?colors.danger:colors.muted}}>{notice}</Text>}
  </View>;
}
