// Subtitle downloads in other formats: the stored SRT converted to WebVTT or plain text.
import {parseSrt} from '../core.mjs';
import {timeMs} from '../transcript.mjs';
import {toVtt,toText,toSrt} from './cues.mjs';

export function exportSubtitles(srtText,format){
 const cues=parseSrt(srtText).map(c=>({startMs:timeMs(c.start),endMs:timeMs(c.end),text:c.text}));
 if(format==='vtt')return {body:toVtt(cues),mime:'text/vtt; charset=utf-8',ext:'.vtt'};
 if(format==='txt')return {body:toText(cues),mime:'text/plain; charset=utf-8',ext:'.txt'};
 if(format==='srt')return {body:toSrt(cues),mime:'application/x-subrip; charset=utf-8',ext:'.srt'};
 throw Error('字幕格式只能是 srt、vtt 或 txt。');
}
