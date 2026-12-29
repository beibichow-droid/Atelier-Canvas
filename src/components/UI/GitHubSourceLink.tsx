import { Github } from 'lucide-react';
import { openProviderWebsite } from '../../features/apiAccess/openProviderWebsite';
import './githubSourceLink.css';

export function GitHubSourceLink({ repository, className = '' }: { repository: string; className?: string }) {
    const url = `https://github.com/${repository}`;
    return <a className={`github-source-link ${className}`} href={url} title={`打开 ${repository}`} onClick={event => { event.preventDefault(); void openProviderWebsite(url); }}><Github size={16} /><span>GitHub</span></a>;
}
