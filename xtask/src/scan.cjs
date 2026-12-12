// Build-only checks. Never echo matching data back to the terminal.
const text=require('node:fs').readFileSync(0).toString('utf8');
const patterns={
  path: /(?:\b[a-z]:[\\/](?![\\/])[^<>|{}"'\s]+|\/(?:Users|home|mnt)\/[^/\s]+\/)/i,
  mail: /[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i,
  account: /(?:account[_ -]?id[\x22\x27\s:=]+|\/accounts\/)[a-f0-9]{32}/i,
  token: /(?:BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:cfut_|cfat_|github_pat_|ghp_|npm_)[A-Za-z0-9_]{24,}|(?:cloudflare_api_token|cf_api_token|api_token)[\x22\x27 ]*[:=][\x22\x27 ]*[A-Za-z0-9_-]{30,})/i,
};
for(const user of [process.env.USERNAME,process.env.USER]){
  if(user?.length>=3)patterns.user=new RegExp('\\b'+user.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\'+String.fromCharCode(36)+'&')+'\\b','i');
}
for(const [name,pattern] of Object.entries(patterns)){
 const m=pattern.exec(text);
 if(m){
   const before=text.slice(0,m.index),prefix=before.split('\0');
   const file=prefix.at(-2);
   const line=prefix.at(-1).split('\n').length;
   const location=file&&/^737-800\/[\w./-]+$/.test(file)?file+' line '+line:'offset '+m.index;
   throw Error('Privacy check failed ('+name+') at '+location);
 }
}
