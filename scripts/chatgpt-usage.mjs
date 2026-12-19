// 本机助手读取正在运行的 Classroom 汇总，不打开任何课程文件或账号设置。
const period=process.argv[2]??'week';
const port=Number(process.argv[3]??process.env.PORT??4317);
if(!['today','week','measurement'].includes(period)||!Number.isInteger(port)||port<1||port>65535){
 console.error('用法：node scripts/chatgpt-usage.mjs [today|week|measurement] [本机端口]');
 process.exitCode=1;
}else{
 try{
  const response=await fetch('http://127.0.0.1:'+port+'/api/usage?period='+period,{redirect:'error',signal:AbortSignal.timeout(10000)});
  const report=response.ok?(await response.json()).chatgpt:null;
  if(typeof report?.text!=='string')throw Error();
  console.log(report.text);
 }catch{
  console.error('无法读取诊断。请确认已启动支持用量诊断的 Classroom，并核对本机端口。');
  process.exitCode=1;
 }
}
