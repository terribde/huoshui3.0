// Development-only UI harness. No cloud calls or real credentials.
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/index.css';
import {AiAssistantPage} from '../../src/components/AiAssistantPage';
import {aiService} from '../../src/services/aiService';
let balance=100, lastStatus:any={status:'not_found',balance}, mode='normal';
aiService.config=async()=>({available:true,cost:7,balance,maxLength:1000});
aiService.status=async()=>lastStatus;
aiService.cancel=async()=>{lastStatus={status:'refunded',balance:100};return lastStatus;};
aiService.chat=async(_body,signal,event)=>{
  if(mode==='slow') { await new Promise<void>((resolve,reject)=>{if(signal.aborted)return reject(new Error('aborted'));signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});}); return; }
  event({type:'status',status:'pending',balance:balance-7});
  const text='### 教师查询示例\n\n| 教师 | 综合评分 | 评价数 |\n| --- | --- | --- |\n| 示例教师 | 4.5 | 12 |\n\n- 课程：高等数学\n- 最新评价：讲解清晰。\n\n**来源：站内教师库。**\n<script>window.__unsafe=true</script>';
  for(const part of text.split(' ')){event({type:'delta',status:'pending',text:part+' '});await new Promise(r=>setTimeout(r,5));}
  balance-=7;lastStatus={status:'settled',balance,cost:7,reply:text};event({type:'done',...lastStatus});
};
function Harness(){
 const [open,setOpen]=useState(true),[user,setUser]=useState<string|null>('test-user'),[points,setPoints]=useState(100);
 const [prompt, setPrompt] = useState<{ text: string } | null>(null);
 return <><nav className="flex gap-4 p-4"><button onClick={()=>setOpen(!open)}>{open ? '离开聊天' : '打开聊天'}</button><button onClick={()=>{mode='slow';setOpen(true);}}>慢速测试</button><button onClick={()=>{setUser(user?null:'test-user');setOpen(true);}}>切换登录</button></nav><AiAssistantPage key={user||'guest'} isActive={open} onBack={()=>setOpen(false)} authReady loginRevision={0} userId={user} userPoints={points} prompt={prompt} onPromptChange={setPrompt} onBalance={setPoints} onLogin={()=>setUser('test-user')}/></>;
}
createRoot(document.getElementById('root')!).render(<Harness/>);
