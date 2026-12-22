# Questions to ask the graph

Cypher for the graph database pane, for this shop and for
[`example-shop-chant`](../example-shop-chant).

**Depends on the `Finding` and `FLAGS` tables.** Questions 1 and 3 read them.
They are filled by a policy check, so check `plans/prod.json` against `policy`
first. The chant project has no saved plan to check, so question 3 has its own
form there.

Tables: `Resource`, `REF` (from a resource to what it refers to), `Finding`,
and `FLAGS` (from a finding to its resource).

## 1. What is denied, worst first?

Denials come before warnings, and within each the finding with the most
dependents comes first.

```cypher
MATCH (f:Finding)
OPTIONAL MATCH (f)-[:FLAGS]->(r:Resource)
OPTIONAL MATCH (r)<-[:REF*1..6]-(o:Resource) WHERE o.key <> r.key
RETURN f.outcome AS outcome, f.rule AS rule, f.address AS address,
       count(DISTINCT o.key) AS dependents, f.message AS message
ORDER BY outcome, dependents DESC, rule
```

Four rows: TF211, TF213 and TF210 denied, then `shop-queue-key` as a warning.

## 2. What does the open security group affect?

Runs on both.

```cypher
MATCH (sg:Resource)
WHERE sg.address = 'aws_security_group.edge'
   OR (sg.kind = 'AWS::EC2::SecurityGroup' AND sg.name = 'edge')
MATCH p = (o:Resource)-[:REF*1..6]->(sg)
RETURN o.key AS key, o.kind AS kind, min(length(p)) AS hops
ORDER BY hops, key
```

Terraform: `module.checkout`, and the `queue_urls` output that reads it.
chant: `checkoutRun`.

## 3. Which services are clean?

A service is clean when no finding is inside it and it refers to nothing with
a finding. In Terraform a service is a module call:

```cypher
MATCH (m:Resource {kind: 'Terraform::Module'})
OPTIONAL MATCH (f:Finding) WHERE f.address STARTS WITH (m.address + '.')
WITH m, count(f) AS inside
OPTIONAL MATCH (m)-[:REF*1..6]->(:Resource)<-[:FLAGS]-(g:Finding)
WITH m, inside, count(DISTINCT g.id) AS reached
RETURN m.key AS key, inside, reached, (inside + reached) = 0 AS clean
ORDER BY clean DESC, key
```

In chant it is an ECS service, and the query names the three resources that
`chant lint` reports:

```cypher
MATCH (s:Resource {kind: 'AWS::ECS::Service'})
OPTIONAL MATCH (s)-[:REF*1..6]->(d:Resource)
WHERE d.name IN ['uploads', 'edge', 'checkoutWork']
RETURN s.key AS key, collect(DISTINCT d.name) AS reached, count(d) = 0 AS clean
ORDER BY clean DESC, key
```

Both: `catalog` is clean and `checkout` is not.

## 4. What references the uploads bucket?

Runs on both.

```cypher
MATCH (b:Resource)
WHERE b.address = 'aws_s3_bucket.uploads'
   OR (b.kind = 'AWS::S3::Bucket' AND b.name = 'uploads')
MATCH (o:Resource)-[e:REF]->(b)
RETURN o.key AS key, o.kind AS kind, e.viaAttr AS via
ORDER BY key
```

Terraform: `module.checkout`, and the bucket's public access block and
encryption, which are resources of their own. chant: `checkoutTask`.
