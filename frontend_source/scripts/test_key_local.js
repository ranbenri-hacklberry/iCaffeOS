import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

// Manually set the key from .env.local
const REMOTE_URL = 'https://gxzsxvbercpkgxraiaex.supabase.co';
const REMOTE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

console.log('--- Testing Key from .env.local ---');
console.log('REMOTE_URL:', REMOTE_URL);
console.log('REMOTE_KEY length:', REMOTE_KEY.length);

async function testConnection() {
    const supabase = createClient(REMOTE_URL, REMOTE_KEY);

    try {
        console.log('Attempting to fetch businesses count...');
        const { data, error, count } = await supabase
            .from('businesses')
            .select('*', { count: 'exact', head: true });

        if (error) {
            console.error('❌ Connection Failed:', error.message);
        } else {
            console.log('✅ Connection Successful!');
            console.log('Business Count:', count);
        }
    } catch (err) {
        console.error('❌ Unexpected Error:', err.message);
    }
}

testConnection();
