import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({mode})=>{
  const env=loadEnv(mode,process.cwd(),"VITE_");
  const url=env.VITE_SUPABASE_URL?.replace(/\/$/,"");
  const key=env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if(Boolean(url)!==Boolean(key)) throw Error("Set both Daymark Supabase variables.");
  if(url&&!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)) throw Error("Use the hosted Supabase project URL.");
  if(key&&!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) throw Error("Use a Supabase publishable key.");
  return {
    base:"./",
    plugins:[tailwindcss(),{
      name:"daymark-social-origin",
      transformIndexHtml:html=>html.replace("connect-src 'self' ws:",
        ["connect-src 'self'",mode==='development'?'ws:':null,url].filter(Boolean).join(' '))
    }]
  };
});
