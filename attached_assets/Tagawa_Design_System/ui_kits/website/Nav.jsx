/* global React */
const { useState } = React;

function Nav({ onNav }) {
  const items = [
    { id: 'home', label: 'início' },
    { id: 'work', label: 'trabalhos' },
    { id: 'about', label: 'a tagawa' },
    { id: 'contact', label: 'contato' },
  ];
  return (
    <nav style={{
      position:'sticky', top:0, zIndex:10,
      background:'rgba(244,235,221,0.92)',
      borderBottom:'1px solid var(--stroke-1)',
      padding:'16px clamp(20px,4vw,48px)',
      display:'flex', alignItems:'center', justifyContent:'space-between',
      fontFamily:'var(--font-sans)',
    }}>
      <a onClick={()=>onNav('home')} style={{cursor:'pointer', display:'flex', alignItems:'center', gap:10}}>
        <img src="../../assets/logo-tagawa-red.svg" alt="Tagawa" style={{height:22, width:'auto'}}/>
      </a>
      <ul style={{display:'flex', gap:32, listStyle:'none', margin:0, padding:0}}>
        {items.map(it => (
          <li key={it.id}>
            <a onClick={()=>onNav(it.id)} style={{
              cursor:'pointer',
              fontSize:13, fontWeight:500,
              color:'var(--fg-2)',
              textTransform:'lowercase',
              letterSpacing:'0.02em',
              textDecoration:'none',
            }}>{it.label}</a>
          </li>
        ))}
      </ul>
      <a onClick={()=>onNav('contact')} style={{
        cursor:'pointer',
        fontSize:12, fontWeight:500,
        letterSpacing:'0.18em', textTransform:'uppercase',
        color:'var(--tg-red)',
        borderBottom:'1px solid var(--tg-red)',
        paddingBottom:2,
      }}>conversar</a>
    </nav>
  );
}

window.Nav = Nav;
