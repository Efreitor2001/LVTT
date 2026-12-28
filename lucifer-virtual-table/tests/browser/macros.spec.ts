import {test,expect} from '@playwright/test';

test.use({reducedMotion:'reduce'});

test('the macro bar follows the selected token and rolls its saved formula',async({page})=>{
 await page.goto('/table?demo=1');
 await expect(page.locator('.app-shell')).toHaveAttribute('data-ready','true');
 await expect(page.getByRole('group',{name:'Макросы персонажа'})).toHaveText('Выберите персонажа');

 await page.getByRole('button',{name:'Персонаж Эйлин',exact:true}).click();
 const aelin=page.getByRole('group',{name:'Макросы Эйлин'});
 await expect(aelin.getByRole('button',{name:/^Атака/})).toHaveAttribute('title','1d20+5');
 await expect(aelin.getByRole('button',{name:/^Урон/})).toHaveAttribute('title','1d8+3');

 await page.getByRole('button',{name:'Настроить макросы'}).click();
 const editor=page.getByRole('dialog',{name:'Макросы'});
 await expect(editor.getByText('Эйлин',{exact:true})).toBeVisible();
 await editor.getByRole('button',{name:'Изменить Урон'}).click();
 await editor.getByLabel('Формула').fill('3d4-1');
 await editor.getByRole('button',{name:'Сохранить макрос'}).click();
 await expect(editor.getByText('3d4-1',{exact:true})).toBeVisible();
 await editor.getByRole('button',{name:'Удалить Внимательность'}).click();
 await expect(editor.getByRole('button',{name:'Удалить Внимательность'})).toHaveCount(0);
 await editor.getByRole('button',{name:'Закрыть окно'}).click();

 await page.getByRole('button',{name:'Персонаж Мира',exact:true}).click();
 const mira=page.getByRole('group',{name:'Макросы Мира'});
 await expect(mira.getByRole('button',{name:/^Атака/})).toHaveAttribute('title','1d20+3');
 await expect(mira.getByRole('button',{name:/^Урон/})).toHaveAttribute('title','1d6+1');
 await expect(mira.getByRole('button',{name:/^Внимательность/})).toBeVisible();

 await page.getByRole('button',{name:'Персонаж Эйлин',exact:true}).click();
 await expect(aelin.getByRole('button',{name:/^Внимательность/})).toHaveCount(0);
 await aelin.getByRole('button',{name:/^Урон/}).click();
 await expect(page.getByRole('dialog',{name:'Бросок костей'}).getByText('3d4-1',{exact:true})).toBeVisible();
 await expect(page.locator('.roll-card-top code').last()).toHaveText('3d4-1');
});
