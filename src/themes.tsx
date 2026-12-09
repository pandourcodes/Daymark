import type { Theme } from './model';

const palettes: {id:Theme;name:string;colors:string[]}[]=[
  {id:'forest',name:'Forest',colors:['#fbf9f5','#e1ebd6','#17662b']},
  {id:'lavender',name:'Lavender Mist',colors:['#f3eaf6','#d3b7dd','#347644']},
  {id:'glacier',name:'Glacier Blue',colors:['#e8f1fb','#add9ed','#087c67']},
  {id:'indigo',name:'Indigo Night',colors:['#1a2450','#eef0fb','#365be2']},
  {id:'graphite',name:'Graphite',colors:['#18191b','#2d3034','#d5d9df']},
  {id:'slate',name:'Slate',colors:['#131c28','#253347','#94bdf3']}
];

const premiumPalettes: typeof palettes=[
  {id:'amber',name:'Midnight Amber',colors:['#0e1725','#26303f','#ffb84d']},
  {id:'neon',name:'Neon Forest',colors:['#111817','#254335','#b8f768']},
  {id:'violet-horizon',name:'Violet Horizon',colors:['#160e27','#593078','#f188df']},
  {id:'arctic-aurora',name:'Arctic Aurora',colors:['#061626','#126a8b','#62eefa']},
  {id:'emerald-dusk',name:'Emerald Dusk',colors:['#051a18','#1a624c','#ffd77e']},
  {id:'ember-sky',name:'Ember Sky',colors:['#15111b','#8a2839','#ffa666']},
  {id:'moonlit-blossom',name:'Moonlit Blossom',colors:['#18152c','#70415e','#ffc3dd']},
  {id:'aurora-tide',name:'Aurora Tide',colors:['#041d27','#177b63','#72ffd2']},
  {id:'golden-eclipse',name:'Golden Eclipse',colors:['#0a190e','#536717','#f1e96c']}
];

export function ThemeSettings({theme,busy,choose}:{theme:Theme;busy:boolean;choose:(theme:Theme)=>void}) {
  return <section className="card theme-settings">
    <h2>Appearance</h2>
    {[{title:'Themes',options:palettes},{title:'Premium themes',options:premiumPalettes}].map(({title,options})=>
      <fieldset className="theme-group" key={title} disabled={busy}>
        <legend>{title}</legend>
        <div className="theme-options">
          {options.map(({id,name,colors})=><label className="theme-option" key={id}>
            <input className="sr-only" type="radio" name="theme" value={id} checked={theme===id} onChange={()=>choose(id)}/>
            <span className="theme-swatches" aria-hidden="true">{colors.map(color=><i key={color} style={{backgroundColor:color}}/>)}</span>
            <span>{name}</span>
          </label>)}
        </div>
      </fieldset>
    )}
  </section>;
}
