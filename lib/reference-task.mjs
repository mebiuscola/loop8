const failureText={
 user_stopped:'手动停止',service_interrupted:'服务中断',observer_disconnected:'网页断开',
 queue_cancelled:'已取消排队。',start_failed:'排队的翻译未能启动，请检查模型设置或材料。',
 timeout:'模型请求超时。',rate_limit:'模型请求被限流。',quota:'模型额度不足。',
 auth:'模型登录或授权失效。',configuration:'模型配置有误。',transport:'模型连接中断。',
 response:'模型回复未通过检查。',failed:'翻译未能完成，请继续翻译或检查模型连接。'
};

export function referenceFailure(error,signal){
 const aborted=signal?.aborted,reason=signal?.reason?.code;
 const status=error?.httpStatus??error?.details?.status;
 const category=error?.category;
 let endReason;
 if(aborted)endReason=reason==='service_interrupted'||reason==='observer_disconnected'?reason:'user_stopped';
 else if(error?.name==='TimeoutError'||['timeout','acp_timeout','tool_timeout'].includes(category))endReason='timeout';
 else if(category==='quota_exhausted'||status===402)endReason='quota';
 else if(category==='rate_limit'||status===429)endReason='rate_limit';
 else if(status===401||status===403||category==='configuration'&&/登录|授权|login|auth/i.test(error?.message||''))endReason='auth';
 else if(category==='configuration'||status===404)endReason='configuration';
 else if(category==='transport'||status>=500||error instanceof TypeError&&error.message==='fetch failed')endReason='transport';
 else if(category==='chatgpt_response'||error?.formatError||/JSON 格式或字段/.test(error?.message||''))endReason='response';
 else endReason='failed';
 return {endReason,error:failureText[endReason]};
}

export function clearReferenceRequest(task){
 delete task.waitingSince;delete task.jobId;delete task.transport;delete task.request;
}

export function finishReferenceTask(task,endReason,error=failureText[endReason]){
 const record={...task};clearReferenceRequest(record);delete record.error;
 return {...record,status:endReason==='complete'?'complete':endReason==='content_filter'?'partial':'error',
  endReason,finished:new Date().toISOString(),...(error?{error}:{})};
}

export function previousReferenceRun(task){
 if(!task)return undefined;
 if(task.status==='queued')return task.previous;
 if(!task.finished&&!task.paused)return undefined;
 const {runId,status,started,finished,paused,phase,endReason,progress,models}=task;
 const legacyStopped=!endReason&&status==='error'&&/^任务已停止，可以继续/.test(task.error||'');
 return {runId,status:legacyStopped?'stopped':status,started,finished,paused,phase,endReason,progress,
  ...(runId?{models}:{})};
}
