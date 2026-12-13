import Link from 'next/link';
import {redirect} from 'next/navigation';
import {ArrowRight, Dices, Flame, Map, Play, Swords, Users} from 'lucide-react';
import {getCurrentUser} from '../lib/server/auth';
import {invitationPath, worldPath} from '../lib/table-routes';

const news = [
  {icon: Swords, title: 'Когда здоровье на нуле', text: 'Спасброски от смерти, стабилизация и последствия добивающих ударов по D&D 5e.'},
  {icon: Map, title: 'Больше контроля над картой', text: 'Видимые области способностей, ластик для тумана войны и настраиваемое освещение.'},
  {icon: Users, title: 'Один стол для всей группы', text: 'Вход по приглашению, общая звуковая атмосфера и загрузка своих токенов.'},
];

export default async function Home({searchParams}: {
  searchParams: Promise<{invite?: string | string[]; world?: string | string[]; setup?: string | string[]}>;
}) {
  const {invite, world, setup} = await searchParams;
  if (typeof invite === 'string') redirect(invitationPath(invite));
  if (typeof world === 'string' && world) redirect(worldPath(world));
  if (setup === '1') redirect('/table?setup=1');
  const user = await getCurrentUser();
  const account = user ? '/account' : '/login';

  return (
    <div className="home-page">
      <header className="home-nav">
        <Link className="table-brand" href="/">
          <span className="table-brand-icon"><Flame size={21}/></span>
          <span>Lucifer <strong>VTT</strong></span>
        </Link>
        <nav aria-label="Главная навигация">
          <Link href="/table?demo=1">Демо</Link>
          <a href="#news">Новости</a>
        </nav>
        <Link className="home-account" href={account}>{user ? 'Мои кампании' : 'Войти'}<ArrowRight size={16}/></Link>
      </header>
      <main>
        <section className="home-hero" aria-labelledby="home-title">
          <div className="home-container home-hero-content">
            <span className="home-kicker"><Dices size={17}/> Виртуальный игровой стол</span>
            <h1 id="home-title">Соберите группу.<br/><em>Откройте карту.</em></h1>
            <p>Ведите кампании, бросайте кости и играйте с друзьями на общих 2D- и 3D-картах.</p>
            <div className="home-actions">
              <Link href="/table?demo=1" className="home-primary"><Play size={17}/>Открыть демо</Link>
              <Link href={account} className="home-secondary">{user ? 'Мои кампании' : 'Войти в аккаунт'}<ArrowRight size={17}/></Link>
            </div>
          </div>
        </section>
        <section className="home-container home-news" id="news" aria-labelledby="news-title">
          <div className="home-section-heading"><h2 id="news-title">Новости стола</h2><time dateTime="2026-12-13">13 декабря 2026</time></div>
          <div className="home-news-grid">
            {news.map(({icon: Icon, title, text}) => (
              <article key={title}><Icon size={21}/><h3>{title}</h3><p>{text}</p></article>
            ))}
          </div>
        </section>
      </main>
      <footer className="home-container home-footer"><span>Lucifer VTT</span><Link href="/table?demo=1">Попробовать стол <ArrowRight size={14}/></Link></footer>
    </div>
  );
}
