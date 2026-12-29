-- Kiosk · migração 006: fotos dos produtos demo (arquivos em public/produtos)
update products set image_url = '/produtos/x-burger.jpg'        where name = 'X-Burger da Praça';
update products set image_url = '/produtos/x-bacon.jpg'         where name = 'X-Bacon Duplo';
update products set image_url = '/produtos/frango-crocante.jpg' where name = 'Frango Crocante';
update products set image_url = '/produtos/batata-frita.jpg'    where name = 'Batata Frita G';
update products set image_url = '/produtos/calabresa.jpg'       where name = 'Calabresa Acebolada';
update products set image_url = '/produtos/refrigerante.jpg'    where name = 'Refrigerante Lata';
update products set image_url = '/produtos/suco.jpg'            where name = 'Suco Natural 500ml';
update products set image_url = '/produtos/churros.jpg'         where name = 'Churros com Doce de Leite';
update products set image_url = '/produtos/acai.jpg'            where name = 'Açaí 500ml';
